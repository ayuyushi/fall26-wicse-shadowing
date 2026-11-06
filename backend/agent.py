"""
Agent setup for the Voice-Activated Personal Finance Assistant.

This wires up a LangChain agent with tools that read from the dummy
data (dummy_amex_data_with_risk_scores.csv) so it can answer questions
like "what's my credit score" or "what fees am I paying" and give
basic advice, grounded in real (dummy) data instead of hallucinating.

"""

import os

import pandas as pd
from dotenv import load_dotenv
from langchain_core.tools import tool
from langchain_ollama import ChatOllama
from langchain.agents import create_agent

load_dotenv()

# reads dummy data
DATA_PATH = os.path.join(
    os.path.dirname(__file__), "dummy_amex_data_with_risk_scores.csv"
)
df = pd.read_csv(DATA_PATH)

# helper function to find a user's row
def _get_user_row(user_id: str) -> pd.Series:
    row = df[df["user_id"] == user_id]
    if row.empty:
        raise ValueError(f"No record found for user_id={user_id}")
    return row.iloc[0]


# ---- Tools

@tool
def get_risk_summary(user_id: str) -> str:
    """Get risk tier, default risk, and account status for a user_id."""
    r = _get_user_row(user_id)
    return (f"{user_id} is in the {r['risk_tier']} tier, default risk is "
            f"{r['default_risk']:.0%}, and the account status is {r['account_status']}.")

@tool
def get_subscription_cost(user_id: str) -> str:
    """Get monthly subscription spend and annual fee for a user_id."""
    r = _get_user_row(user_id)
    yearly = r["subscriptions_monthly"] * 12 + r["annual_fee"]
    return f"{user_id} pays about ${yearly:.0f}/year in subscriptions and card fees."

@tool
def get_credit_score(user_id: str) -> str:
    """Get the current risk/credit score for a given user_id."""
    row = _get_user_row(user_id)
    return f"{user_id}'s current credit score is {int(row['risk_score'])}."


@tool
def get_spending_summary(user_id: str) -> str:
    """Get the average monthly spend and current balance for a user_id."""
    row = _get_user_row(user_id)
    return (
        f"{user_id} spends about ${row['avg_monthly_spend']:.2f}/month on average, "
        f"with a current balance of ${row['current_balance']:.2f} "
        f"out of a ${row['credit_limit']:.2f} limit."
    )


@tool
def get_fees_and_apr(user_id: str) -> str:
    """Get the annual fee, APR, and rewards rate for a user_id's card."""
    row = _get_user_row(user_id)
    return (
        f"{user_id}'s card has an annual fee of ${row['annual_fee']:.2f}, "
        f"an APR of {row['apr']}%, and a rewards rate of {row['rewards_rate']}x."
    )


@tool
def get_credit_factors(user_id: str) -> str:
    """Get credit utilization, account age, number of open accounts, and recent hard inquiries for a user_id."""
    r = _get_user_row(user_id)
    return (
        f"{user_id} is using {r['utilization_ratio']:.0%} of their credit limit, "
        f"has had their account for {int(r['account_age_months'])} months, "
        f"has {int(r['num_open_accounts'])} open accounts, and "
        f"{int(r['hard_inquiries_last_12mo'])} hard inquiries in the last 12 months."
    )

@tool
def get_credit_improvement_advice(user_id: str) -> str:
    """Give data-based credit guidance for the weakest factor in this demo's model."""
    row = _get_user_row(user_id)

    factors = {
        "payment history": row["payment_history_score"],
        "credit utilization": row["utilization_score"],
        "credit history length": row["history_length_score"],
        "credit mix": row["credit_mix_score"],
        "recent inquiries": row["inquiries_score"],
    }
    weakest = min(factors, key=factors.get)

    if weakest == "payment history":
        late_payments = int(row["late_payments"])
        on_time_payments = int(row["on_time_payments"])
        total_payments = late_payments + on_time_payments
        advice = (
            f"The data lists {late_payments} late and {on_time_payments} on-time "
            f"payments ({total_payments} total). Focus on making upcoming payments "
            "by their due dates."
        )
        if not bool(row["autopay_on"]):
            advice += " A due-date reminder or autopay may help you stay on track."
    elif weakest == "credit utilization":
        balance = float(row["current_balance"])
        credit_limit = float(row["credit_limit"])
        utilization = float(row["utilization_ratio"])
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
        account_age_months = int(row["account_age_months"])
        advice = (
            f"The listed account is {account_age_months} months old "
            f"(about {account_age_months / 12:.1f} years). Account age takes time "
            "to build; consider keeping it open if it remains affordable and in good standing."
        )
    elif weakest == "credit mix":
        open_accounts = int(row["num_open_accounts"])
        advice = (
            f"The data lists {open_accounts} open credit "
            f"{'account' if open_accounts == 1 else 'accounts'}. LUCI treats "
            "that as a weak mix signal, but don't take on debt or open an account just "
            "to change this estimate."
        )
    else:
        inquiries = int(row["hard_inquiries_last_12mo"])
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
    "and non-intimidating. Always call a tool rather than guessing numbers."
    "If you need clarification, ask the user for more information. If you don't know the answer, say so."
    "If the user asks for advice, give it based on the data you can access through the tools."
    "Do not include information that is not in the tools or the data. Do not make up numbers or advice."
)

# creates the mini LangChain agent
def build_agent():
    """Build the LangChain agent with the local Ollama model."""
    llm = ChatOllama(model="llama3.2", temperature=0)
    return create_agent(model=llm, tools=TOOLS, system_prompt=SYSTEM_PROMPT)


# writes both the agent and the tools to the console for demonstration
if __name__ == "__main__":
    try:
        agent = build_agent()
        response = agent.invoke(
            {
                "messages": [
                    (
                        "user",
                        "How's user_001 doing? What's their score and any advice?",
                    )
                ]
            }
        )
        print("\nFINAL ANSWER:\n", response["messages"][-1].content)
    except Exception as exc:
        print(f"Ollama model is unavailable: {exc}\n")
        print("Demoing tools directly (no LLM):\n")
        for t in TOOLS:
            print(t.invoke({"user_id": "user_001"}))
