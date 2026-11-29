import asyncio
import logging
import os
import re
from typing import Literal

import pandas as pd
from fastapi import Depends, FastAPI, Header, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, field_validator, model_validator

from agent import CURRENT_USER, NO_PROFILE_REPLY, build_agent, run_for_user

from auth_store import (
    authenticate,
    create_account,
    delete_session,
    get_history,
    get_session_email,
    save_exchange,
)
from data import compute_risk_score
from profile_store import get_profile, save_profile
from router import has_finance_term, parse_payoff, route_question

logger = logging.getLogger("luci")

app = FastAPI()
agent = build_agent()
app.add_middleware(
    CORSMiddleware,
    # Set ALLOWED_ORIGINS to your frontend URL(s), comma separated, before deploying.
    allow_origins=os.getenv("ALLOWED_ORIGINS", "*").split(","),
    allow_methods=["*"],
    allow_headers=["*"],
)

AGENT_TIMEOUT_SECONDS = float(os.getenv("AGENT_TIMEOUT_SECONDS", "60"))
HISTORY_MESSAGES = 6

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
TIMEOUT_REPLY = "That is taking longer than expected. Please try again in a moment."
ERROR_REPLY = "Sorry, something went wrong on my end. Please try again."
UNSURE_REPLY = (
    "I couldn't find that in your profile details. You can ask about your "
    "credit score, balance, utilization, APR and fees, inquiries, payment "
    "history, or subscriptions."
)

# Catches replies where a small model talks about its own tools.
_TOOL_LEAK_RE = re.compile(
    r"\b(?:call(?:ing)? (?:a|the) tool|tool call|i made a mistake|i was supposed to)\b",
    re.IGNORECASE,
)


def get_deterministic_account_answer(user_id: str, question: str) -> str | None:
    builder = route_question(question)
    if builder is None:
        return None
    return run_for_user(user_id, builder)


def _recent_messages(email: str) -> list[tuple[str, str]]:
    """Last few messages for context. Adjust if get_history uses another shape."""
    try:
        history = get_history(email)
    except Exception:
        logger.exception("Could not load history")
        return []
    messages: list[tuple[str, str]] = []
    for item in history[-HISTORY_MESSAGES:]:
        if not isinstance(item, dict):
            continue
        if "role" in item and "content" in item:
            messages.append((str(item["role"]), str(item["content"])))
        elif "question" in item and "reply" in item:
            messages.append(("user", str(item["question"])))
            messages.append(("assistant", str(item["reply"])))
    return messages[-HISTORY_MESSAGES:]


def _clean_reply(content) -> str:
    if isinstance(content, list):
        content = " ".join(
            part.get("text", "") if isinstance(part, dict) else str(part)
            for part in content
        )
    reply = str(content or "").strip()
    if not reply or _TOOL_LEAK_RE.search(reply):
        return UNSURE_REPLY
    return reply


class Q(BaseModel):
    text: str = Field(max_length=4000)


class Credentials(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        normalized = value.strip().lower()
        if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", normalized):
            raise ValueError("Enter a valid email address.")
        return normalized


class SignUpCredentials(Credentials):
    password: str = Field(min_length=8, max_length=128)


CountryCode = Literal["US", "India", "China", "Canada", "Mexico", "UK"]
CreditAccountType = Literal[
    "credit_card",
    "student_loan",
    "auto_loan",
    "mortgage",
    "personal_loan",
    "other_credit",
]


class ManualProfile(BaseModel):
    user_name: str = Field(min_length=1, max_length=120)
    account_age_months: int = Field(ge=0, le=1200)
    credit_history_months: int | None = Field(default=None, ge=0, le=1200)
    credit_account_types: list[CreditAccountType] = Field(default_factory=list, max_length=6)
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
    subscription_details: str = Field(default="", max_length=1200)

    @model_validator(mode="after")
    def validate_account_status(self):
        if (
            self.credit_history_months is not None
            and self.credit_history_months < self.account_age_months
        ):
            raise ValueError(
                "Oldest credit account age must be at least as long as this account's age."
            )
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

    @field_validator("credit_account_types")
    @classmethod
    def reject_duplicate_credit_types(cls, value: list[CreditAccountType]):
        if len(set(value)) != len(value):
            raise ValueError("Select each credit account type only once.")
        return value


def current_user(
    authorization: str | None = Header(default=None),
) -> str:
    token = _bearer_token(authorization)
    email = get_session_email(token)
    if email is None:
        raise HTTPException(status_code=401, detail="Session is invalid or expired.")
    return email


def _bearer_token(authorization: str | None) -> str:
    scheme, _, token = (authorization or "").partition(" ")
    if scheme.lower() != "bearer" or not re.fullmatch(r"[A-Za-z0-9_-]{43}", token):
        raise HTTPException(status_code=401, detail="Authentication required.")
    return token


@app.post("/auth/signup", status_code=201)
def sign_up(credentials: SignUpCredentials):
    token = create_account(credentials.email, credentials.password)
    if token is None:
        raise HTTPException(status_code=409, detail="An account with this email already exists.")
    return {"access_token": token, "token_type": "bearer", "email": credentials.email}


@app.post("/auth/login")
def log_in(credentials: Credentials):
    token = authenticate(credentials.email, credentials.password)
    if token is None:
        raise HTTPException(status_code=401, detail="Email or password is incorrect.")
    return {"access_token": token, "token_type": "bearer", "email": credentials.email}


@app.post("/auth/logout", status_code=204)
def log_out(authorization: str | None = Header(default=None)):
    delete_session(_bearer_token(authorization))
    return Response(status_code=204)


@app.get("/history")
def chat_history(email: str = Depends(current_user)):
    return {"messages": get_history(email)}


@app.post("/chat")
async def chat(
    q: Q,
    request: Request,
    email: str = Depends(current_user),
):
    question = q.text.strip()

    def finish(reply: str):
        save_exchange(email, question, reply)
        return {"reply": reply}

    if not question:
        return finish(CLARIFICATION_REPLY)

    # Payoff math is done in code, not by the model.
    payoff_reply = parse_payoff(question)
    if payoff_reply is not None:
        return finish(payoff_reply)

    finance_related = has_finance_term(question)
    if not finance_related and len(question.split()) <= 3:
        return finish(CLARIFICATION_REPLY)
    if not finance_related:
        return finish(OUT_OF_SCOPE_REPLY)
    if get_profile(email) is None:
        return finish(NO_PROFILE_REPLY)

    # Simple factual questions are answered straight from the profile.
    deterministic_reply = get_deterministic_account_answer(email, question)
    if deterministic_reply is not None:
        return finish(deterministic_reply)

    # Everything else goes to the agent. The tools read the user from the session.
    CURRENT_USER.set(email)
    messages = _recent_messages(email) + [("user", question)]
    task = asyncio.create_task(agent.ainvoke({"messages": messages}))
    loop = asyncio.get_running_loop()
    deadline = loop.time() + AGENT_TIMEOUT_SECONDS
    while True:
        done, _ = await asyncio.wait({task}, timeout=0.1)
        if done:
            break
        if await request.is_disconnected():
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
            return Response(status_code=499)
        if loop.time() > deadline:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
            logger.warning("Agent timed out for question: %s", question)
            return finish(TIMEOUT_REPLY)

    try:
        result = await task
        reply = _clean_reply(result["messages"][-1].content)
    except Exception:
        logger.exception("Agent failed for question: %s", question)
        reply = ERROR_REPLY
    return finish(reply)


@app.post("/generate-data")
def generate_data(profile: ManualProfile, email: str = Depends(current_user)):
    profile_data = profile.model_dump()
    generated = pd.DataFrame([{"user_id": email, **profile_data}])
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
    save_profile(email, saved_profile)
    preview = [
        {
            "user_id": email,
            "user_name": row["user_name"],
            "credit_score": int(row["risk_score"]),
            "risk_tier": str(row["risk_tier"]),
            "account_status": row["account_status"],
        }
        for _, row in scored.head(5).iterrows()
    ]
    return {"count": len(scored), "preview": preview}


# Run from the backend directory with: uvicorn api:app --host 0.0.0.0 --port 8000