import asyncio
import json
import logging
import os
import re
import threading
from typing import BinaryIO, Literal

import pandas as pd
from google.auth.exceptions import GoogleAuthError
from google.auth.transport.requests import Request as GoogleRequest
from google.oauth2 import id_token
from fastapi import (
    Depends,
    FastAPI,
    File as FastAPIFile,
    Header,
    HTTPException,
    Request,
    Response,
    UploadFile,
)
from fastapi.responses import StreamingResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, field_validator, model_validator

from agent import (
    CURRENT_USER,
    NO_PROFILE_REPLY,
    build_agent,
    build_user_context,
    run_for_user,
)

from auth_store import (
    authenticate,
    admin_emails,
    create_account,
    create_google_session,
    delete_session,
    get_history,
    get_session_email,
    get_session_identity,
    list_users,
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
_whisper_model = None
_whisper_lock = threading.Lock()

CLARIFICATION_REPLY = (
    "I'm happy to help. What would you like to know about your credit or spending?"
)
TIMEOUT_REPLY = "That is taking longer than expected. Please try again in a moment."
ERROR_REPLY = "I'm sorry, something went wrong on my end. Could you try again?"
UNSURE_REPLY = (
    "I'm sorry, I couldn't answer that well. Could you tell me a little more "
    "about what you'd like to know about your credit or spending?"
)

# Only these exact questions, or short factual ones, skip the model.
_SUGGESTED_QUESTIONS = {
    "what's my credit score",
    "what fees am i paying",
    "how can i improve my score",
    "what is my monthly subscription cost",
    "what is my credit utilization",
    "what is my credit history length",
    "what is my credit mix",
    "what are recent inquiries on my account",
}

# Questions needing explanation, judgment, or a refusal go to the model.
_NEEDS_MODEL_RE = re.compile(
    r"\b(why|should|would|could|can|what if|explain|mean|means|help|improve|raise|"
    r"lower|reduce|increase|boost|build|affect|hurt|compare|good|bad|normal|"
    r"how do|how does|how can|and|but|worried|stressed|move|transfer|change|"
    r"hide|send|password)\b"
)

# Old canned replies are left out of context so the model does not copy them.
_STALE_REPLY_STARTS = (
    "Sorry, LUCI can only provide input",
    "Could you clarify what",
    "I couldn't find that in your profile",
)

# Catches replies where a small model talks about its own tools.
_TOOL_LEAK_RE = re.compile(
    r"\b(?:call(?:ing)? (?:a|the) tool|tool call|i made a mistake|i was supposed to)\b",
    re.IGNORECASE,
)


def get_deterministic_account_answer(user_id: str, question: str) -> str | None:
    normalized = question.lower().replace("\u2019", "'").strip(" ?.!")
    if normalized not in _SUGGESTED_QUESTIONS and _NEEDS_MODEL_RE.search(normalized):
        return None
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
        if "role" in item and ("text" in item or "content" in item):
            content = str(item.get("text") or item.get("content") or "")
            if not content.startswith(_STALE_REPLY_STARTS):
                messages.append((str(item["role"]), content))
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


def _quick_chat_reply(email: str, question: str) -> str | None:
    if not question:
        return CLARIFICATION_REPLY

    payoff_reply = parse_payoff(question)
    if payoff_reply is not None:
        return payoff_reply

    if has_finance_term(question) and get_profile(email) is None:
        return NO_PROFILE_REPLY

    # None sends the question to the model.
    return get_deterministic_account_answer(email, question)


def _streamed_text(content) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "".join(
            part["text"]
            for part in content
            if isinstance(part, dict) and isinstance(part.get("text"), str)
        )
    return ""


def _sse_event(event: str, **data: str) -> str:
    return f"data: {json.dumps({'type': event, **data})}\n\n"


def _transcribe_audio(audio_file: BinaryIO) -> str:
    global _whisper_model
    with _whisper_lock:
        if _whisper_model is None:
            from faster_whisper import WhisperModel

            _whisper_model = WhisperModel(
                "base.en",
                device="cpu",
                compute_type="int8",
            )
        segments, _ = _whisper_model.transcribe(
            audio_file,
            beam_size=5,
            vad_filter=True,
        )
        return " ".join(segment.text.strip() for segment in segments).strip()


class Q(BaseModel):
    text: str = Field(max_length=4000)


class Credentials(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=128)
    account_type: Literal["standard", "admin"] = "standard"

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        normalized = value.strip().lower()
        if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", normalized):
            raise ValueError("Enter a valid email address.")
        return normalized


class SignUpCredentials(Credentials):
    password: str = Field(min_length=8, max_length=128)


class GoogleCredentials(BaseModel):
    id_token: str = Field(min_length=1, max_length=8192)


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


def current_admin(
    authorization: str | None = Header(default=None),
) -> str:
    token = _bearer_token(authorization)
    identity = get_session_identity(token)
    if identity is None:
        raise HTTPException(status_code=401, detail="Session is invalid or expired.")
    if (
        identity["auth_method"] != "local"
        or identity["role"] != "admin"
        or identity["email"] not in admin_emails()
    ):
        raise HTTPException(status_code=403, detail="Administrator access required.")
    return identity["email"]


def _bearer_token(authorization: str | None) -> str:
    scheme, _, token = (authorization or "").partition(" ")
    if scheme.lower() != "bearer" or not re.fullmatch(r"[A-Za-z0-9_-]{43}", token):
        raise HTTPException(status_code=401, detail="Authentication required.")
    return token


@app.post("/auth/signup", status_code=201)
def sign_up(credentials: SignUpCredentials):
    is_admin = credentials.account_type == "admin"
    if is_admin and credentials.email not in admin_emails():
        raise HTTPException(
            status_code=403,
            detail="This email is not configured for administrator access.",
        )
    if not is_admin and credentials.email in admin_emails():
        raise HTTPException(
            status_code=403,
            detail="Use Continue as admin for this email address.",
        )
    token = create_account(
        credentials.email,
        credentials.password,
        "admin" if is_admin else "user",
    )
    if token is None:
        raise HTTPException(status_code=409, detail="An account with this email already exists.")
    return {
        "access_token": token,
        "token_type": "bearer",
        "email": credentials.email,
        "role": "admin" if is_admin else "user",
    }


@app.post("/auth/login")
def log_in(credentials: Credentials):
    is_admin = credentials.account_type == "admin"
    if is_admin and credentials.email not in admin_emails():
        raise HTTPException(
            status_code=403,
            detail="This email is not configured for administrator access.",
        )
    if not is_admin and credentials.email in admin_emails():
        raise HTTPException(
            status_code=403,
            detail="Use Continue as admin for this email address.",
        )
    authentication = authenticate(
        credentials.email,
        credentials.password,
        "admin" if is_admin else "user",
    )
    if authentication is None:
        raise HTTPException(status_code=401, detail="Email or password is incorrect.")
    token, role = authentication
    return {
        "access_token": token,
        "token_type": "bearer",
        "email": credentials.email,
        "role": role,
    }


def verify_google_id_token(encoded_token: str) -> dict[str, object]:
    client_id = os.environ.get("GOOGLE_OAUTH_CLIENT_ID", "").strip()
    if not client_id:
        raise HTTPException(
            status_code=503,
            detail="Google sign-in is not configured on the backend.",
        )
    try:
        claims = id_token.verify_oauth2_token(
            encoded_token, GoogleRequest(), audience=client_id
        )
    except ValueError as error:
        raise HTTPException(status_code=401, detail="Google ID token is invalid.") from error
    except GoogleAuthError as error:
        logger.exception("Could not verify the Google ID token")
        raise HTTPException(
            status_code=503,
            detail="Google sign-in verification is temporarily unavailable.",
        ) from error
    if (
        claims.get("email_verified") is not True
        or not isinstance(claims.get("email"), str)
        or not isinstance(claims.get("sub"), str)
    ):
        raise HTTPException(
            status_code=401,
            detail="Google must provide a verified email address.",
        )
    return claims


@app.post("/auth/google")
def google_sign_in(credentials: GoogleCredentials):
    claims = verify_google_id_token(credentials.id_token)
    email = str(claims["email"]).strip().lower()
    subject = str(claims["sub"])
    if email in admin_emails():
        raise HTTPException(
            status_code=403,
            detail="Administrator accounts must use Continue as admin.",
        )
    session = create_google_session(email, subject)
    if session is None:
        raise HTTPException(
            status_code=409,
            detail="This Google account is already linked to another LUCI account.",
        )
    token, is_new_user = session
    return {
        "access_token": token,
        "token_type": "bearer",
        "email": email,
        "role": "user",
        "is_new_user": is_new_user,
    }


@app.post("/auth/logout", status_code=204)
def log_out(authorization: str | None = Header(default=None)):
    delete_session(_bearer_token(authorization))
    return Response(status_code=204)


@app.get("/history")
def chat_history(email: str = Depends(current_user)):
    return {"messages": get_history(email)}


@app.get("/profile")
def current_profile(email: str = Depends(current_user)):
    return {"profile": get_profile(email)}


def _regular_user_exists(email: str) -> bool:
    return any(
        user["email"] == email
        and user["role"] != "admin"
        and email not in admin_emails()
        for user in list_users()
    )


@app.get("/admin/users")
def admin_users(_: str = Depends(current_admin)):
    users = []
    for user in list_users():
        if user["role"] == "admin" or user["email"] in admin_emails():
            continue
        profile = get_profile(user["email"])
        name = profile.get("user_name") if profile is not None else None
        users.append(
            {
                "email": user["email"],
                "user_name": name if isinstance(name, str) else user["email"],
            }
        )
    return {"users": users}


@app.get("/admin/users/{user_email}/history")
def admin_user_history(
    user_email: str,
    _: str = Depends(current_admin),
):
    if not _regular_user_exists(user_email):
        raise HTTPException(status_code=404, detail="User not found.")
    return {"messages": get_history(user_email)}


@app.get("/admin/users/{user_email}/profile")
def admin_user_profile(
    user_email: str,
    _: str = Depends(current_admin),
):
    if not _regular_user_exists(user_email):
        raise HTTPException(status_code=404, detail="User not found.")
    return {"profile": get_profile(user_email)}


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

    quick_reply = _quick_chat_reply(email, question)
    if quick_reply is not None:
        return finish(quick_reply)

    # Everything else goes to the agent. The tools read the user from the session.
    CURRENT_USER.set(email)
    messages = [
        ("system", build_user_context(email)),
        *_recent_messages(email),
        ("user", question),
    ]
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


@app.post("/chat/stream")
async def chat_stream(
    q: Q,
    request: Request,
    email: str = Depends(current_user),
):
    question = q.text.strip()

    async def stream_reply():
        quick_reply = _quick_chat_reply(email, question)
        if quick_reply is not None:
            save_exchange(email, question, quick_reply)
            yield _sse_event("replace", text=quick_reply)
            yield _sse_event("done", reply=quick_reply)
            return

        context_token = CURRENT_USER.set(email)
        messages = [
            ("system", build_user_context(email)),
            *_recent_messages(email),
            ("user", question),
        ]
        queue: asyncio.Queue[tuple[str, str | None]] = asyncio.Queue()

        async def produce_tokens():
            try:
                async for message, metadata in agent.astream(
                    {"messages": messages},
                    stream_mode="messages",
                ):
                    if metadata.get("langgraph_node") != "model":
                        continue
                    text = _streamed_text(getattr(message, "content", None))
                    if text:
                        await queue.put(("chunk", text))
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.exception("Agent stream failed for question: %s", question)
                await queue.put(("error", None))
            finally:
                await queue.put(("end", None))

        task = asyncio.create_task(produce_tokens())
        accumulated: list[str] = []
        loop = asyncio.get_running_loop()
        deadline = loop.time() + AGENT_TIMEOUT_SECONDS
        try:
            while True:
                if await request.is_disconnected():
                    task.cancel()
                    await asyncio.gather(task, return_exceptions=True)
                    return

                remaining = deadline - loop.time()
                if remaining <= 0:
                    task.cancel()
                    await asyncio.gather(task, return_exceptions=True)
                    save_exchange(email, question, TIMEOUT_REPLY)
                    yield _sse_event("replace", text=TIMEOUT_REPLY)
                    yield _sse_event("done", reply=TIMEOUT_REPLY)
                    return

                try:
                    event, text = await asyncio.wait_for(
                        queue.get(), timeout=min(0.1, remaining)
                    )
                except asyncio.TimeoutError:
                    if task.done() and queue.empty():
                        break
                    continue

                if event == "chunk" and text is not None:
                    accumulated.append(text)
                    yield _sse_event("chunk", text=text)
                elif event == "error":
                    reply = ERROR_REPLY
                    save_exchange(email, question, reply)
                    yield _sse_event("replace", text=reply)
                    yield _sse_event("done", reply=reply)
                    return
                elif event == "end":
                    break

            await task
            reply = _clean_reply("".join(accumulated))
            save_exchange(email, question, reply)
            if reply != "".join(accumulated):
                yield _sse_event("replace", text=reply)
            yield _sse_event("done", reply=reply)
        finally:
            if not task.done():
                task.cancel()
                await asyncio.gather(task, return_exceptions=True)
            CURRENT_USER.reset(context_token)

    return StreamingResponse(
        stream_reply(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.post("/transcribe")
async def transcribe(
    file: UploadFile = FastAPIFile(...),
    _: str = Depends(current_user),
):
    try:
        if not await file.read(1):
            raise HTTPException(status_code=400, detail="Audio file is empty.")
        await file.seek(0)
        text = await asyncio.to_thread(_transcribe_audio, file.file)
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Audio transcription failed")
        raise HTTPException(
            status_code=500,
            detail="Audio transcription failed. Check the backend logs.",
        ) from exc
    finally:
        await file.close()
    return {"text": text}


@app.post("/generate-data")
def generate_data(profile: ManualProfile, email: str = Depends(current_user)):
    return _save_scored_profile(profile, email)


@app.put("/admin/users/{user_email}/profile")
def admin_update_user_profile(
    profile: ManualProfile,
    user_email: str,
    _: str = Depends(current_admin),
):
    if not _regular_user_exists(user_email):
        raise HTTPException(status_code=404, detail="User not found.")
    return _save_scored_profile(profile, user_email)


def _save_scored_profile(profile: ManualProfile, email: str):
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