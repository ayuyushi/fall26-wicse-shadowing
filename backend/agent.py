"""
Agent setup for the Voice-Activated Personal Finance Assistant.

This wires up a LangChain agent with tools that read from the dummy
data (dummy_amex_data_with_risk_scores.csv) so it can answer questions
like "what's my credit score" or "what fees am I paying" and give
basic advice, grounded in real (dummy) data instead of hallucinating.

"""

import os
import pandas as pd
from langchain.agents import create_agent
from langchain.tools import tool
from langchain_openai import ChatOpenAI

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
    #Get risk tier, default risk, and account status for a user_id.
    r = _get_user_row(user_id)
    return (f"{user_id} is in the {r['risk_tier']} tier, default risk is "
            f"{r['default_risk']:.0%}, and the account status is {r['account_status']}.")

@tool
def get_subscription_cost(user_id: str) -> str:
    #Get monthly subscription spend and annual fee for a user_id.
    r = _get_user_row(user_id)
    yearly = r["subscriptions_monthly"] * 12 + r["annual_fee"]
    return f"{user_id} pays about ${yearly:.0f}/year in subscriptions and card fees."

@tool
def get_credit_score(user_id: str) -> str:
    #Get the current risk/credit score for a given user_id.
    row = _get_user_row(user_id)
    return f"{user_id}'s current credit score is {int(row['risk_score'])}."


@tool
def get_spending_summary(user_id: str) -> str:
    #Get the average monthly spend and current balance for a user_id.
    row = _get_user_row(user_id)
    return (
        f"{user_id} spends about ${row['avg_monthly_spend']:.2f}/month on average, "
        f"with a current balance of ${row['current_balance']:.2f} "
        f"out of a ${row['credit_limit']:.2f} limit."
    )


@tool
def get_fees_and_apr(user_id: str) -> str:
    #Get the annual fee, APR, and rewards rate for a user_id's card.
    row = _get_user_row(user_id)
    return (
        f"{user_id}'s card has an annual fee of ${row['annual_fee']:.2f}, "
        f"an APR of {row['apr']}%, and a rewards rate of {row['rewards_rate']}x."
    )


@tool
def get_credit_improvement_advice(user_id: str) -> str:
    #Give advice on how a user_id could improve their credit score,
    #based on which factor is dragging their score down the most.
    row = _get_user_row(user_id)

    factors = {
        "payment history": row["payment_history_score"],
        "credit utilization": row["utilization_score"],
        "credit history length": row["history_length_score"],
        "credit mix": row["credit_mix_score"],
        "recent inquiries": row["inquiries_score"],
    }
    weakest = min(factors, key=factors.get)

    advice_map = {
        "payment history": "Focus on making every payment on time going forward — "
        "this is the single biggest factor in your score.",
        "credit utilization": "Try to pay down your balance so it's under 30% of "
        "your credit limit — high utilization is hurting your score.",
        "credit history length": "This factor improves naturally over time simply "
        "by keeping your account open and in good standing.",
        "credit mix": "Consider whether you need another type of credit account, "
        "but don't open new accounts just for this — the impact is small.",
        "recent inquiries": "Avoid applying for new credit for a while — recent "
        "hard inquiries are pulling your score down.",
    }

    return (
        f"For {user_id}, the biggest factor holding back your score is "
        f"{weakest}. {advice_map[weakest]}"
    )


TOOLS = [
    get_credit_score, # the 300-850 score
    get_spending_summary, # the average monthly spend and current balance
    get_fees_and_apr, # the annual fee, APR, and rewards rate for a user_id's card
    get_credit_improvement_advice, # advice on how to improve credit score based on weakest factor
    get_risk_summary, # risk tier, default risk, and account status for a user_id
    get_subscription_cost # monthly subscription spend and annual fees and card fees for a user_id
]

# this sets the tone and always tells the AI to call a tool rather than guessing numbers
SYSTEM_PROMPT = (
    "You are a friendly personal finance assistant for college students. "
    "Use the tools to answer questions about the user's credit score, "
    "spending, fees, and how to improve their credit. Keep answers short "
    "and non-intimidating. Always call a tool rather than guessing numbers."
)

# creates the mini LangChain agent
def build_agent():
    """Builds the LangChain agent. Requires OPENAI_API_KEY to be set."""
    llm = ChatOpenAI(model="gpt-4o-mini", temperature=0) # consistent answers
    return create_agent(llm, TOOLS, system_prompt=SYSTEM_PROMPT)


# writes both the agent and the tools to the console for demonstration
if __name__ == "__main__":
    if os.getenv("OPENAI_API_KEY"):
        # Full agent demo (needs a real API key)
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
    else:
        # No API key available 
        print("No OPENAI_API_KEY set — demoing tools directly (no LLM):\n")
        for t in TOOLS:
            print(t.invoke({"user_id": "user_001"}))
