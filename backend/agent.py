"""
Agent setup for the Voice-Activated Personal Finance Assistant.

This wires up a LangChain agent with tools that read the profile submitted
by the signed-in user so answers use the latest entered account details.

"""

from dotenv import load_dotenv
from langchain_core.tools import tool
from langchain_ollama import ChatOllama
from langchain.agents import create_agent
from profile_store import UserProfile, get_profile

load_dotenv()

def _get_user_profile(user_id: str) -> UserProfile:
    profile = get_profile(user_id)
    if profile is None:
        raise ValueError(f"No profile found for user_id={user_id}")
    return profile


def _number(profile: UserProfile, key: str) -> float:
    return float(profile[key])


def _count(profile: UserProfile, key: str) -> int:
    return int(profile[key])


def _text(profile: UserProfile, key: str) -> str:
    return str(profile[key])


# ---- Tools

@tool
def get_risk_summary(user_id: str) -> str:
    """Get risk tier, default risk, and account status for a user_id."""
    profile = _get_user_profile(user_id)
    return (
        f"{user_id} is in the {_text(profile, 'risk_tier')} tier, default risk is "
        f"{_number(profile, 'default_risk'):.0%}, and the account status is "
        f"{_text(profile, 'account_status')}."
    )

@tool
def get_subscription_cost(user_id: str) -> str:
    """Get monthly subscription spend and annual fee for a user_id."""
    profile = _get_user_profile(user_id)
    yearly = _number(profile, "subscriptions_monthly") * 12 + _number(profile, "annual_fee")
    return f"{user_id} pays about ${yearly:.0f}/year in subscriptions and card fees."

@tool
def get_credit_score(user_id: str) -> str:
    """Get the current risk/credit score for a given user_id."""
    profile = _get_user_profile(user_id)
    return f"{user_id}'s current credit score is {_count(profile, 'risk_score')}."


@tool
def get_spending_summary(user_id: str) -> str:
    """Get the average monthly spend and current balance for a user_id."""
    profile = _get_user_profile(user_id)
    return (
        f"{user_id} spends about ${_number(profile, 'avg_monthly_spend'):.2f}/month "
        f"on average, with a current balance of "
        f"${_number(profile, 'current_balance'):.2f} out of a "
        f"${_number(profile, 'credit_limit'):.2f} limit."
    )


@tool
def get_fees_and_apr(user_id: str) -> str:
    """Get the annual fee, APR, and rewards rate for a user_id's card."""
    profile = _get_user_profile(user_id)
    return (
        f"{user_id}'s card has an annual fee of "
        f"${_number(profile, 'annual_fee'):.2f}, "
        f"an APR of {_number(profile, 'apr')}%, and a rewards rate of "
        f"{_number(profile, 'rewards_rate')}x."
    )


@tool
def get_credit_factors(user_id: str) -> str:
    """Get credit utilization, account age, number of open accounts, and recent hard inquiries for a user_id."""
    profile = _get_user_profile(user_id)
    return (
        f"{user_id} is using {_number(profile, 'utilization_ratio'):.0%} of their "
        f"credit limit, has had their account for "
        f"{_count(profile, 'account_age_months')} months, has "
        f"{_count(profile, 'num_open_accounts')} open accounts, and "
        f"{_count(profile, 'hard_inquiries_last_12mo')} hard inquiries in the "
        "last 12 months."
    )

@tool
def get_credit_improvement_advice(user_id: str) -> str:
    """Give data-based credit guidance for the weakest factor in this demo's model."""
    profile = _get_user_profile(user_id)

    factors = {
        "payment history": _number(profile, "payment_history_score"),
        "credit utilization": _number(profile, "utilization_score"),
        "credit history length": _number(profile, "history_length_score"),
        "credit mix": _number(profile, "credit_mix_score"),
        "recent inquiries": _number(profile, "inquiries_score"),
    }
    weakest = min(factors, key=factors.get)

    if weakest == "payment history":
        late_payments = _count(profile, "late_payments")
        on_time_payments = _count(profile, "on_time_payments")
        total_payments = late_payments + on_time_payments
        advice = (
            f"The data lists {late_payments} late and {on_time_payments} on-time "
            f"payments ({total_payments} total). Focus on making upcoming payments "
            "by their due dates."
        )
        if not bool(profile["autopay_on"]):
            advice += " A due-date reminder or autopay may help you stay on track."
    elif weakest == "credit utilization":
        balance = _number(profile, "current_balance")
        credit_limit = _number(profile, "credit_limit")
        utilization = _number(profile, "utilization_ratio")
        if credit_limit > 0:
            target_balance = credit_limit * 0.30
            amount_to_target = max(0.0, balance - target_balance)
            if utilization > 0.30:
                advice = (
                    f"The listed balance is ${balance:,.2f} on a "
                    f"${credit_limit:,.2f} limit ({utilization:.0%} utilization). "
                    f"For a 30% utilization guideline, the balance would be about "
                    f"${target_balance:,.2f} or less—roughly ${amount_to_target:,.2f} "
                    "below the listed balance."
                )
            else:
                advice = (
                    f"The listed balance is ${balance:,.2f} on a "
                    f"${credit_limit:,.2f} limit ({utilization:.0%} utilization), "
                    "already below the common 30% guideline."
                )
        else:
            advice = "The credit limit is missing or invalid, so utilization guidance is unavailable."
    elif weakest == "credit history length":
        account_age_months = _count(profile, "account_age_months")
        advice = (
            f"The listed account is {account_age_months} months old "
            f"(about {account_age_months / 12:.1f} years). Account age takes time "
            "to build; consider keeping it open if it remains affordable and in good standing."
        )
    elif weakest == "credit mix":
        open_accounts = _count(profile, "num_open_accounts")
        advice = (
            f"The data lists {open_accounts} open credit "
            f"{'account' if open_accounts == 1 else 'accounts'}. LUCI treats "
            "that as a weak mix signal, but don't take on debt or open an account just "
            "to change this estimate."
        )
    else:
        inquiries = _count(profile, "hard_inquiries_last_12mo")
        advice = (
            f"The data lists {inquiries} hard "
            f"{'inquiry' if inquiries == 1 else 'inquiries'} in the last 12 months. "
            "Apply for new credit only when you need it, since applications can result "
            "in hard inquiries."
        )

    return (
        f"In LUCI's scoring model, {weakest} is the weakest factor for "
        f"{user_id}. {advice}"
    )


TOOLS = [
    get_credit_score, # the 300-850 score
    get_spending_summary, # the average monthly spend and current balance
    get_fees_and_apr, # the annual fee, APR, and rewards rate for a user_id's card
    get_credit_improvement_advice, # advice on how to improve credit score based on weakest factor
    get_risk_summary, # risk tier, default risk, and account status for a user_id
    get_subscription_cost, # monthly subscription spend and annual fees and card fees for a user_id
    get_credit_factors # credit utilization, account age, number of open accounts, and recent hard inquiries for a user_id
]

# this sets the tone and always tells the AI to call a tool rather than guessing numbers
SYSTEM_PROMPT = (
    "You are a friendly personal finance assistant for college students. "
    "Use the tools to answer questions about the user's credit score, "
    "spending, fees, and how to improve their credit. Keep answers short "
    "and non-intimidating. For account-specific facts, always call a tool "
    "rather than guessing numbers. If a question is incomplete or could refer "
    "to more than one thing, ask one short clarifying question before using a "
    "tool. If the requested information is not available in the tools, say so "
    "and do not invent facts. Give advice only when it is supported by the "
    "available account data. For requests unrelated to the user's credit, "
    "spending, fees, or account, apologize and direct them to a relevant "
    "qualified resource instead of answering from general knowledge."
)

# creates the mini LangChain agent
def build_agent():
    """Build the LangChain agent with the local Ollama model."""
    llm = ChatOllama(model="llama3.2", temperature=0)
    return create_agent(model=llm, tools=TOOLS, system_prompt=SYSTEM_PROMPT)


if __name__ == "__main__":
    print("Start the API and submit a profile in the app before using the agent.")
