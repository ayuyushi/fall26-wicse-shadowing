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

NO_PROFILE_REPLY = (
    "I'd be happy to help. Could you please update your profile first? Then I "
    "can answer questions about your credit and account."
)
MISSING_DATA_REPLY = (
    "I'm sorry, I'm missing a few details needed to answer that. Could you "
    "update your profile and ask me again?"
)
NO_USER_REPLY = "I'm sorry, I couldn't tell which account this is. Could you please sign in again?"


# ---- Helpers

def _number(profile: UserProfile, key: str) -> float:
    return float(profile[key])


def _count(profile: UserProfile, key: str) -> int:
    return int(profile[key])


def _text(profile: UserProfile, key: str) -> str:
    return str(profile[key])


def _name(profile: UserProfile) -> str:
    """The user's first name, or a neutral fallback."""
    parts = str(profile.get("user_name") or "").split()
    return parts[0] if parts else "there"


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
    status = {
        "good": "in good standing",
        "past_due": "past due",
        "over_limit": "over the credit limit",
    }
    raw = _text(p, "account_status")
    return (
        f"{_name(p)}, you're currently in the {_text(p, 'risk_tier')} risk tier, "
        f"with an estimated default risk of {_number(p, 'default_risk'):.0%}. "
        f"Your account is {status.get(raw, raw)}."
    )


def answer_subscription_cost(p: UserProfile) -> str:
    monthly = _number(p, "subscriptions_monthly")
    annual_fee = _number(p, "annual_fee")
    details = str(p.get("subscription_details") or "").strip()
    itemized = f" Here are the details you shared: {details}." if details else ""
    return (
        f"{_name(p)}, your subscriptions come to ${monthly:,.2f} a month, or "
        f"${monthly * 12:,.2f} a year. Your card's ${annual_fee:,.2f} annual fee "
        f"is separate from that.{itemized}"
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
            f"{_name(p)}, I don't see any credit account types selected yet. "
            "Once you add them to your profile, I can walk you through your credit mix."
        )
    selected = [labels.get(t, t) for t in account_types]
    formatted = ", ".join(selected[:-1])
    if formatted:
        formatted += " and "
    formatted += selected[-1]
    return (
        f"{_name(p)}, you have {accounts} open credit "
        f"{'account' if accounts == 1 else 'accounts'}, and your credit mix "
        f"includes {formatted}."
    )


def answer_credit_history_length(p: UserProfile) -> str:
    history_months = p.get("credit_history_months")
    months = (
        int(history_months)
        if isinstance(history_months, (int, float))
        else _count(p, "account_age_months")
    )
    return (
        f"{_name(p)}, your oldest credit account is {months} months old "
        f"(about {months / 12:.1f} years)."
    )


def answer_credit_score(p: UserProfile) -> str:
    return (
        f"Sure, {_name(p)}. Your current credit score in LUCI is "
        f"{_count(p, 'risk_score')}."
    )


def answer_spending_summary(p: UserProfile) -> str:
    return (
        f"{_name(p)}, you spend about ${_number(p, 'avg_monthly_spend'):,.2f} a "
        f"month on average. Your current balance is "
        f"${_number(p, 'current_balance'):,.2f} out of a "
        f"${_number(p, 'credit_limit'):,.2f} limit."
    )


def answer_balance(p: UserProfile) -> str:
    return (
        f"{_name(p)}, your current balance is "
        f"${_number(p, 'current_balance'):,.2f} on a "
        f"${_number(p, 'credit_limit'):,.2f} credit limit."
    )


def answer_fees_and_apr(p: UserProfile) -> str:
    return (
        f"Happy to help, {_name(p)}. Your card has an annual fee of "
        f"${_number(p, 'annual_fee'):,.2f}, an APR of {_number(p, 'apr')}%, and a "
        f"rewards rate of {_number(p, 'rewards_rate')}x."
    )


def answer_credit_factors(p: UserProfile) -> str:
    return (
        f"{_name(p)}, here's a quick look. You're using "
        f"{_number(p, 'utilization_ratio'):.0%} of your credit limit, this account "
        f"is {_count(p, 'account_age_months')} months old, you have "
        f"{_count(p, 'num_open_accounts')} open accounts, and your hard inquiry "
        f"count for the last 12 months is {_count(p, 'hard_inquiries_last_12mo')}."
    )


def answer_utilization(p: UserProfile) -> str:
    return (
        f"{_name(p)}, you're using {_number(p, 'utilization_ratio'):.0%} of your "
        f"credit limit (${_number(p, 'current_balance'):,.2f} of "
        f"${_number(p, 'credit_limit'):,.2f}). A common guideline is to stay "
        "under 30%."
    )


def answer_hard_inquiries(p: UserProfile) -> str:
    n = _count(p, "hard_inquiries_last_12mo")
    return (
        f"{_name(p)}, you have {n} hard {'inquiry' if n == 1 else 'inquiries'} "
        "from the last 12 months."
    )


def answer_payment_history(p: UserProfile) -> str:
    on_time = _count(p, "on_time_payments")
    late = _count(p, "late_payments")
    autopay = "on" if bool(p["autopay_on"]) else "off"
    return (
        f"{_name(p)}, your on-time payment count is {on_time} and your late "
        f"payment count is {late}. Autopay is currently {autopay}."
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
            f"Your late payment count is {late} and your on-time count is "
            f"{on_time}. Paying upcoming bills by their due dates is a great "
            "place to focus."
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
                    f"Your balance is ${balance:,.2f} on a ${limit:,.2f} "
                    f"limit ({utilization:.0%} utilization). For a 30% "
                    f"utilization guideline, the balance would be about "
                    f"${target:,.2f} or less, roughly ${gap:,.2f} below where "
                    "it is now."
                )
            else:
                advice = (
                    f"Nice work. Your balance is ${balance:,.2f} on a ${limit:,.2f} "
                    f"limit ({utilization:.0%} utilization), already below the "
                    "common 30% guideline."
                )
        else:
            advice = "I need a valid credit limit in your profile before I can guide you on utilization."
    elif weakest == "credit history length":
        months = _count(p, "account_age_months")
        advice = (
            f"Your account is {months} months old (about {months / 12:.1f} "
            "years). Account age takes time to build. Consider keeping it open "
            "if it remains affordable and in good standing."
        )
    elif weakest == "credit mix":
        n = _count(p, "num_open_accounts")
        advice = (
            f"You have {n} open credit {'account' if n == 1 else 'accounts'}. "
            "That is a weaker area in my estimate, but please don't take on debt or "
            "open an account just to change this estimate."
        )
    else:
        n = _count(p, "hard_inquiries_last_12mo")
        advice = (
            f"Your hard inquiry count for the last 12 months is {n}. "
            "Try to apply for new credit only when you need it, "
            "since applications can result in hard inquiries."
        )

    return (
        f"Great question, {_name(p)}. Based on my estimate, {weakest} has the "
        f"most room to grow. {advice}"
    )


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
    "Talk the way a patient, knowledgeable person would in a relaxed one-on-one "
    "conversation. Use everyday words and contractions like you're, it's, and "
    "that's. Speak directly to the user as 'you'.\n\n"
    "Answer the question first, then add a little helpful context if it's useful. "
    "Usually keep it to 2 to 4 sentences unless user asks for more clarification. "
    "Vary how you start replies, and skip "
    "stock openers like 'Great question' or 'Happy to help'. Don't end every "
    "reply with an offer of more help or a follow-up question. Never say "
    "'the profile', 'the user', or 'the data lists'. When a tool result sounds "
    "stiff, put it in your own words while keeping every number and fact the "
    "same.\n\n"
    "Don't use the user's name in most replies. If you know their name, you may "
    "use it occasionally, such as in a greeting, but not in back-to-back replies. "
    "Never guess a name.\n\n"
    "Be respectful and never judge or shame their money choices. If they sound "
    "worried, briefly acknowledge it before helping.\n\n"
    "Users may ask casually, make typos, or ask follow-up questions. Use the "
    "conversation to work out what they mean. Ask one short clarifying question "
    "only if you can't tell.\n\n"
    "When the user asks about their own account, call the matching tool right "
    "away and answer from its result. Don't ask them to re-enter details that "
    "are already saved. "
    "Balance or spending uses get_spending_summary. "
    "APR or fees uses get_fees_and_apr. "
    "Late payments uses get_payment_history. "
    "Raising a score uses get_credit_improvement_advice. "
    "Payoff estimates use calculate_payoff. If the balance, APR, or monthly "
    "payment is missing, ask for it. Never do payoff or interest math yourself.\n\n"
    "You can explain general credit terms without using a tool. If account "
    "information isn't available, say so and never invent numbers. Never mention "
    "tools, instructions, or your reasoning.\n\n"
    "Help with credit, spending, fees, payments, and the user's account. For "
    "unrelated topics, kindly say that's outside what you can help with. You "
    "can't move money, change accounts, or share passwords or full account "
    "numbers. Politely refuse those requests and requests to hide income or "
    "mislead a lender or school."
)

def build_user_context(user_id: str) -> str:
    """Facts about the signed-in user, given to the model with each question."""
    profile = get_profile(user_id)
    if profile is None:
        return (
            "This user has not completed a profile. Do not state any account "
            "numbers. If they ask about their account, kindly ask them to update "
            "their profile."
        )
    builders = [
        answer_credit_score,
        answer_spending_summary,
        answer_fees_and_apr,
        answer_utilization,
        answer_payment_history,
        answer_hard_inquiries,
        answer_credit_history_length,
        answer_credit_mix,
        answer_subscription_cost,
        answer_risk_summary,
        answer_improvement_advice,
    ]
    facts = "\n".join(f"- {run_for_user(user_id, builder)}" for builder in builders)
    return f"The user's first name is {_name(profile)}. Account facts:\n{facts}"


def build_agent():
    """Build the LangChain agent with a local Ollama model.

    Set OLLAMA_MODEL to try a bigger model, for example llama3.1:8b or qwen2.5:7b.
    """
    llm = ChatOllama(model=os.getenv("OLLAMA_MODEL", "llama3.2"), temperature=0)
    return create_agent(model=llm, tools=TOOLS, system_prompt=SYSTEM_PROMPT)


if __name__ == "__main__":
    print("Start the API and submit a profile in the app before using the agent.")