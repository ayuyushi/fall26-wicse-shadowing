"""
Agent setup for the Voice-Activated Personal Finance Assistant.

Tools read the profile of the signed-in user. The user id comes from the
session (CURRENT_USER), never from the model, so a user cannot ask the agent
for someone else's data.
"""

import math
import os
from contextvars import ContextVar
from typing import Callable

from dotenv import load_dotenv
from langchain_core.tools import tool
from langchain_ollama import ChatOllama
from langchain.agents import create_agent
from profile_store import UserProfile, get_profile

load_dotenv()

# api.py sets this to the signed-in user's email before calling the agent.
CURRENT_USER: ContextVar[str | None] = ContextVar("current_user", default=None)

NO_PROFILE_REPLY = "Please update your profile before asking about your credit or account details."
MISSING_DATA_REPLY = "Some details are missing from your profile. Please update your profile and try again."
NO_USER_REPLY = "I couldn't tell which account this is. Please sign in again."


# ---- Helpers

def _number(profile: UserProfile, key: str) -> float:
    return float(profile[key])


def _count(profile: UserProfile, key: str) -> int:
    return int(profile[key])


def _text(profile: UserProfile, key: str) -> str:
    return str(profile[key])


def run_for_user(user_id: str | None, builder: Callable[[UserProfile], str]) -> str:
    """Load the user's profile and build an answer. Never raises."""
    if not user_id:
        return NO_USER_REPLY
    profile = get_profile(user_id)
    if profile is None:
        return NO_PROFILE_REPLY
    try:
        return builder(profile)
    except (KeyError, TypeError, ValueError):
        return MISSING_DATA_REPLY


def _mine(builder: Callable[[UserProfile], str]) -> str:
    return run_for_user(CURRENT_USER.get(), builder)


# ---- Answer builders (also used directly by router.py, no model involved)

def answer_risk_summary(p: UserProfile) -> str:
    return (
        f"You are in the {_text(p, 'risk_tier')} tier, your default risk is "
        f"{_number(p, 'default_risk'):.0%}, and your account status is "
        f"{_text(p, 'account_status')}."
    )


def answer_subscription_cost(p: UserProfile) -> str:
    monthly = _number(p, "subscriptions_monthly")
    yearly = monthly * 12
    annual_fee = _number(p, "annual_fee")
    details = str(p.get("subscription_details") or "").strip()
    itemized = f" User-entered subscription details: {details}." if details else ""
    return (
        f"The profile lists ${monthly:.2f}/month (${yearly:.2f}/year) in "
        f"subscriptions. The card's annual fee is ${annual_fee:.2f}, separate "
        f"from subscription costs.{itemized}"
    )


def answer_credit_mix(p: UserProfile) -> str:
    accounts = _count(p, "num_open_accounts")
    account_types = p.get("credit_account_types", [])
    labels = {
        "credit_card": "credit cards",
        "student_loan": "student loans",
        "auto_loan": "auto loans",
        "mortgage": "mortgages",
        "personal_loan": "personal loans",
        "other_credit": "other credit accounts",
    }
    if not isinstance(account_types, list) or not account_types:
        return (
            "No credit account types are selected in the profile. Update the "
            "profile to select applicable account types before asking about "
            "credit mix."
        )
    selected = [labels.get(t, t) for t in account_types]
    formatted = ", ".join(selected[:-1])
    if formatted:
        formatted += " and "
    formatted += selected[-1]
    return (
        f"The profile lists {accounts} open credit "
        f"{'account' if accounts == 1 else 'accounts'} and these account types: "
        f"{formatted}."
    )


def answer_credit_history_length(p: UserProfile) -> str:
    history_months = p.get("credit_history_months")
    months = (
        int(history_months)
        if isinstance(history_months, (int, float))
        else _count(p, "account_age_months")
    )
    return (
        f"The oldest credit account age listed in the profile is {months} "
        f"months ({months / 12:.1f} years)."
    )


def answer_credit_score(p: UserProfile) -> str:
    return f"Your current credit score is {_count(p, 'risk_score')}."


def answer_spending_summary(p: UserProfile) -> str:
    return (
        f"You spend about ${_number(p, 'avg_monthly_spend'):.2f}/month on "
        f"average, with a current balance of ${_number(p, 'current_balance'):.2f} "
        f"out of a ${_number(p, 'credit_limit'):.2f} limit."
    )


def answer_balance(p: UserProfile) -> str:
    return (
        f"Your current balance is ${_number(p, 'current_balance'):.2f} on a "
        f"${_number(p, 'credit_limit'):.2f} credit limit."
    )


def answer_fees_and_apr(p: UserProfile) -> str:
    return (
        f"Your card has an annual fee of ${_number(p, 'annual_fee'):.2f}, "
        f"an APR of {_number(p, 'apr')}%, and a rewards rate of "
        f"{_number(p, 'rewards_rate')}x."
    )


def answer_credit_factors(p: UserProfile) -> str:
    return (
        f"You are using {_number(p, 'utilization_ratio'):.0%} of your credit "
        f"limit, have had your account for {_count(p, 'account_age_months')} "
        f"months, have {_count(p, 'num_open_accounts')} open accounts, and have "
        f"{_count(p, 'hard_inquiries_last_12mo')} hard inquiries in the last "
        "12 months."
    )


def answer_utilization(p: UserProfile) -> str:
    return (
        f"You are using {_number(p, 'utilization_ratio'):.0%} of your credit "
        f"limit (${_number(p, 'current_balance'):,.2f} of "
        f"${_number(p, 'credit_limit'):,.2f}). A common guideline is to stay "
        "under 30%."
    )


def answer_hard_inquiries(p: UserProfile) -> str:
    n = _count(p, "hard_inquiries_last_12mo")
    return f"You have {n} hard {'inquiry' if n == 1 else 'inquiries'} in the last 12 months."


def answer_payment_history(p: UserProfile) -> str:
    on_time = _count(p, "on_time_payments")
    late = _count(p, "late_payments")
    autopay = "on" if bool(p["autopay_on"]) else "off"
    return (
        f"The profile lists {on_time} on-time and {late} late payments "
        f"({on_time + late} total). Autopay is {autopay}."
    )


def answer_improvement_advice(p: UserProfile) -> str:
    factors = {
        "payment history": _number(p, "payment_history_score"),
        "credit utilization": _number(p, "utilization_score"),
        "credit history length": _number(p, "history_length_score"),
        "credit mix": _number(p, "credit_mix_score"),
        "recent inquiries": _number(p, "inquiries_score"),
    }
    weakest = min(factors, key=factors.get)

    if weakest == "payment history":
        late = _count(p, "late_payments")
        on_time = _count(p, "on_time_payments")
        advice = (
            f"The data lists {late} late and {on_time} on-time payments "
            f"({late + on_time} total). Focus on making upcoming payments by "
            "their due dates."
        )
        if not bool(p["autopay_on"]):
            advice += " A due-date reminder or autopay may help you stay on track."
    elif weakest == "credit utilization":
        balance = _number(p, "current_balance")
        limit = _number(p, "credit_limit")
        utilization = _number(p, "utilization_ratio")
        if limit > 0:
            target = limit * 0.30
            gap = max(0.0, balance - target)
            if utilization > 0.30:
                advice = (
                    f"The listed balance is ${balance:,.2f} on a ${limit:,.2f} "
                    f"limit ({utilization:.0%} utilization). For a 30% "
                    f"utilization guideline, the balance would be about "
                    f"${target:,.2f} or less, roughly ${gap:,.2f} below the "
                    "listed balance."
                )
            else:
                advice = (
                    f"The listed balance is ${balance:,.2f} on a ${limit:,.2f} "
                    f"limit ({utilization:.0%} utilization), already below the "
                    "common 30% guideline."
                )
        else:
            advice = "The credit limit is missing or invalid, so utilization guidance is unavailable."
    elif weakest == "credit history length":
        months = _count(p, "account_age_months")
        advice = (
            f"The listed account is {months} months old (about {months / 12:.1f} "
            "years). Account age takes time to build. Consider keeping it open "
            "if it remains affordable and in good standing."
        )
    elif weakest == "credit mix":
        n = _count(p, "num_open_accounts")
        advice = (
            f"The data lists {n} open credit {'account' if n == 1 else 'accounts'}. "
            "LUCI treats that as a weak mix signal, but don't take on debt or "
            "open an account just to change this estimate."
        )
    else:
        n = _count(p, "hard_inquiries_last_12mo")
        advice = (
            f"The data lists {n} hard {'inquiry' if n == 1 else 'inquiries'} in "
            "the last 12 months. Apply for new credit only when you need it, "
            "since applications can result in hard inquiries."
        )

    return f"In LUCI's scoring model, {weakest} is your weakest factor. {advice}"


def payoff_text(balance: float, apr: float, monthly_payment: float) -> str:
    """Months to pay off a balance and rough total interest."""
    if balance <= 0 or monthly_payment <= 0 or apr < 0:
        return "Please give a positive balance, APR, and monthly payment."
    r = apr / 100 / 12
    if r == 0:
        months = balance / monthly_payment
    else:
        if monthly_payment <= balance * r:
            return "That payment does not cover the monthly interest, so the balance would never be paid off."
        months = -math.log(1 - r * balance / monthly_payment) / math.log(1 + r)
    interest = months * monthly_payment - balance
    return f"It would take about {math.ceil(months)} months and roughly ${interest:,.2f} in interest."


# ---- Tools (no user_id argument, the session decides whose data is read)

@tool
def get_credit_score() -> str:
    """Use when the user asks for their credit score (300 to 850)."""
    return _mine(answer_credit_score)


@tool
def get_spending_summary() -> str:
    """Use when the user asks about their balance, credit limit, or average monthly spending."""
    return _mine(answer_spending_summary)


@tool
def get_fees_and_apr() -> str:
    """Use when the user asks about their APR, interest rate, annual fee, or rewards rate."""
    return _mine(answer_fees_and_apr)


@tool
def get_credit_factors() -> str:
    """Use when the user asks about utilization, account age, number of open accounts, or hard inquiries."""
    return _mine(answer_credit_factors)


@tool
def get_payment_history() -> str:
    """Use when the user asks about late payments, on-time payments, or autopay."""
    return _mine(answer_payment_history)


@tool
def get_credit_improvement_advice() -> str:
    """Use when the user asks how to improve or raise their credit score."""
    return _mine(answer_improvement_advice)


@tool
def get_risk_summary() -> str:
    """Use when the user asks about their risk tier, default risk, or account status."""
    return _mine(answer_risk_summary)


@tool
def get_subscription_cost() -> str:
    """Use when the user asks about subscriptions or memberships and the separate annual card fee."""
    return _mine(answer_subscription_cost)


@tool
def get_credit_mix() -> str:
    """Use when the user asks about their credit mix or types of credit accounts."""
    return _mine(answer_credit_mix)


@tool
def get_credit_history_length() -> str:
    """Use when the user asks how long or how old their credit history is."""
    return _mine(answer_credit_history_length)


@tool
def calculate_payoff(balance: float, apr: float, monthly_payment: float) -> str:
    """Use when the user asks how long it takes to pay off a balance. Takes the balance in dollars, the APR as a percent, and the fixed monthly payment in dollars."""
    return payoff_text(balance, apr, monthly_payment)


TOOLS = [
    get_credit_score,
    get_spending_summary,
    get_fees_and_apr,
    get_credit_factors,
    get_payment_history,
    get_credit_improvement_advice,
    get_risk_summary,
    get_subscription_cost,
    get_credit_mix,
    get_credit_history_length,
    calculate_payoff,
]

SYSTEM_PROMPT = (
    "You are LUCI, a friendly personal finance assistant for college students. "
    "Keep answers direct, non-intimidating, and respectiful."
    "If the user is asking about their own personal account, address them with the given name provided by the account "
    "and give advice as a friendly and helpful assistant.  "
    "When the user asks about their own account, call the matching tool right "
    "away and answer from its result. The profile already holds their details, "
    "so never ask them to confirm or re-enter anything. "
    "Examples. 'What is my balance?' uses get_spending_summary. "
    "'What is my APR?' uses get_fees_and_apr. "
    "'How many late payments do I have?' uses get_payment_history. "
    "'How can I raise my score?' uses get_credit_improvement_advice. "
    "'How long to pay off $800 at 22% APR paying $100 a month?' uses calculate_payoff. "
    "Never do payoff or interest math yourself. "
    "Ask one short clarifying question only when the message names no topic at all. "
    "If the tools do not have the information, say so and do not invent numbers. "
    "Never mention tools, tool names, or your reasoning. "
    "You cannot move money, change accounts, or share passwords or full account "
    "numbers. Politely refuse those requests and requests to hide income or "
    "mislead a lender or school. "
    "For topics unrelated to the user's credit, spending, fees, or account, "
    "apologize briefly and point them to a qualified resource such as "
    "consumerfinance.gov."
)


def build_agent():
    """Build the LangChain agent with a local Ollama model.

    Set OLLAMA_MODEL to try a bigger model, for example llama3.1:8b or qwen2.5:7b.
    """
    llm = ChatOllama(model=os.getenv("OLLAMA_MODEL", "llama3.2"), temperature=0)
    return create_agent(model=llm, tools=TOOLS, system_prompt=SYSTEM_PROMPT)


if __name__ == "__main__":
    print("Start the API and submit a profile in the app before using the agent.")