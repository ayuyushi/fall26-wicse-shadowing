import asyncio
from typing import Literal

import pandas as pd
from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, model_validator

from agent import build_agent
from data import compute_risk_score
from profile_store import get_profile, save_profile

app = FastAPI()
agent = build_agent()
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

FINANCE_TERMS = {
    "account", "apr", "autopay", "balance", "card", "credit", "debt",
    "fee", "finance", "financial", "inquiry", "interest", "limit",
    "payment", "score", "spend", "subscription", "utilization",
}
CLARIFICATION_REPLY = (
    "Could you clarify what you'd like to know? For example, I can help with "
    "your credit score, account fees, balance, or credit utilization."
)
OUT_OF_SCOPE_REPLY = (
    "Sorry, LUCI can only provide input on the credit and account information "
    "available in this demo. For other financial questions, you could consult "
    "the Consumer Financial Protection Bureau at consumerfinance.gov or a "
    "qualified financial professional."
)


class Q(BaseModel):
    user_id: str
    text: str


CountryCode = Literal["US", "India", "China", "Canada", "Mexico", "UK"]


class ManualProfile(BaseModel):
    user_id: str = Field(min_length=1, max_length=255)
    user_name: str = Field(min_length=1, max_length=120)
    account_age_months: int = Field(ge=0, le=1200)
    credit_limit: float = Field(gt=0)
    current_balance: float = Field(ge=0)
    on_time_payments: int = Field(ge=0)
    late_payments: int = Field(ge=0)
    num_open_accounts: int = Field(ge=1)
    hard_inquiries_last_12mo: int = Field(ge=0)
    avg_monthly_spend: float = Field(ge=0)
    annual_fee: float = Field(ge=0)
    apr: float = Field(ge=0, le=100)
    rewards_rate: float = Field(ge=0)
    age: int = Field(ge=18, le=120)
    country: CountryCode
    annual_income: float = Field(ge=0)
    num_cards: int = Field(ge=1)
    account_status: Literal["good", "past_due", "over_limit"]
    autopay_on: bool
    subscriptions_monthly: float = Field(ge=0)

    @model_validator(mode="after")
    def validate_account_status(self):
        balance_is_over_limit = self.current_balance > self.credit_limit
        if balance_is_over_limit and self.account_status != "over_limit":
            raise ValueError(
                "Current balance is above the credit limit; choose 'Over the credit limit'."
            )
        if not balance_is_over_limit and self.account_status == "over_limit":
            raise ValueError(
                "Choose 'Over the credit limit' only when the current balance exceeds the credit limit."
            )
        return self


@app.post("/chat")
async def chat(q: Q, request: Request):
    question = q.text.strip()
    if not question:
        return {"reply": CLARIFICATION_REPLY}

    words = question.lower().split()
    has_finance_term = any(
        term in word.strip(".,?!:;()[]{}\"'")
        for word in words
        for term in FINANCE_TERMS
    )
    if not has_finance_term and len(words) <= 3:
        return {"reply": CLARIFICATION_REPLY}
    if not has_finance_term:
        return {"reply": OUT_OF_SCOPE_REPLY}
    if get_profile(q.user_id) is None:
        return {
            "reply": "Please update your profile before asking about your credit or account details."
        }

    task = asyncio.create_task(
        agent.ainvoke({"messages": [("user", f"user_id={q.user_id}. {question}")]})
    )
    while True:
        done, _ = await asyncio.wait({task}, timeout=0.1)
        if done:
            break
        if await request.is_disconnected():
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
            return Response(status_code=499)
    result = await task
    return {"reply": result["messages"][-1].content}


@app.post("/generate-data")
def generate_data(profile: ManualProfile):
    profile_data = profile.model_dump(exclude={"user_id"})
    generated = pd.DataFrame([{"user_id": profile.user_id, **profile_data}])
    scored, _ = compute_risk_score(generated)
    scored_row = scored.iloc[0]
    saved_profile = {
        **profile.model_dump(),
        "risk_score": int(scored_row["risk_score"]),
        "risk_tier": str(scored_row["risk_tier"]),
        "default_risk": float(scored_row["default_risk"]),
        "utilization_ratio": float(scored_row["utilization_ratio"]),
        "payment_history_score": float(scored_row["payment_history_score"]),
        "utilization_score": float(scored_row["utilization_score"]),
        "history_length_score": float(scored_row["history_length_score"]),
        "credit_mix_score": float(scored_row["credit_mix_score"]),
        "inquiries_score": float(scored_row["inquiries_score"]),
    }
    save_profile(profile.user_id, saved_profile)
    preview = [
        {
            "user_id": profile.user_id,
            "user_name": row["user_name"],
            "credit_score": int(row["risk_score"]),
            "risk_tier": str(row["risk_tier"]),
            "account_status": row["account_status"],
        }
        for _, row in scored.head(5).iterrows()
    ]
    return {"count": len(scored), "preview": preview}


# Run from the backend directory with: uvicorn api:app --host 0.0.0.0 --port 8000
