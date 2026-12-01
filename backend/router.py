import re
from typing import Callable

from agent import (
    answer_balance,
    answer_credit_factors,
    answer_credit_history_length,
    answer_credit_mix,
    answer_credit_score,
    answer_fees_and_apr,
    answer_hard_inquiries,
    answer_improvement_advice,
    answer_payment_history,
    answer_risk_summary,
    answer_spending_summary,
    answer_subscription_cost,
    answer_utilization,
    payoff_text,
)

# Whole-word matching, so "fee" does not match "coffee". A trailing "s" is allowed.
FINANCE_TERMS = [
    "account", "apr", "autopay", "balance", "bill", "card", "credit", "debt",
    "fee", "finance", "financial", "history", "income", "inquiries", "inquiry",
    "interest", "limit", "loan", "mix", "payment", "rewards", "score", "spend",
    "spending", "spent", "subscription", "utilization",
]
_FINANCE_RE = re.compile(
    r"\b(?:" + "|".join(sorted(FINANCE_TERMS, key=len, reverse=True)) + r")s?\b"
)

# Longer questions are more likely to need real reasoning, so they go to the agent.
MAX_ROUTE_WORDS = 12

_ROUTES: list[tuple[re.Pattern, Callable]] = [
    (re.compile(r"subscription|membership"), answer_subscription_cost),
    (re.compile(r"credit mix|mix of (?:my )?credit"), answer_credit_mix),
    (
        re.compile(
            r"history length|length of my (?:credit )?history"
            r"|(?:long|length|old).*credit history|credit history.*(?:long|length|old)"
        ),
        answer_credit_history_length,
    ),
    (
        re.compile(r"\b(?:improve|raise|boost|increase)\b.*\b(?:score|credit)\b"),
        answer_improvement_advice,
    ),
    (re.compile(r"inquir|hard pull"), answer_hard_inquiries),
    (re.compile(r"utilization"), answer_utilization),
    (re.compile(r"late payment|on[- ]time|payment history|autopay"), answer_payment_history),
    (re.compile(r"\bapr\b|annual fee|\bfees?\b|rewards|interest rate"), answer_fees_and_apr),
    (re.compile(r"\brisk\b|default|account status|\btier\b"), answer_risk_summary),
    (re.compile(r"credit score|\bmy score\b|\bscore\b"), answer_credit_score),
    (re.compile(r"balance|credit limit|\blimit\b"), answer_balance),
    (
        re.compile(r"monthly spend|spending|how much (?:do|did) i spend|average spend"),
        answer_spending_summary,
    ),
]

_PAYOFF_RE = re.compile(r"pay(?:ing)? (?:it )?off|payoff|paid off")
_PERCENT_RE = re.compile(r"(\d+(?:\.\d+)?)\s*%")
_DOLLARS_RE = re.compile(r"\$\s*([\d,]+(?:\.\d+)?)")


def has_finance_term(question: str) -> bool:
    return bool(_FINANCE_RE.search(question.lower()))


_PERSONAL_RE = re.compile(r"\b(?:i|my|me)\b")
_DEFINITION_RE = re.compile(r"^(?:what(?:'s|’s| is| are| does)|define)\b")
_MONTHLY_RE = re.compile(
    r"\$\s*([\d,]+(?:\.\d+)?)\s*"
    r"(?:(?:a|per|each|every)\s+month|/\s*mo(?:nth)?\b|monthly)"
)


def route_question(question: str) -> Callable | None:
    """Return the answer builder for a simple factual question, or None."""
    q = question.lower().strip()
    if len(q.split()) > MAX_ROUTE_WORDS:
        return None
    # Payoff questions need the calculator or the model.
    if _PAYOFF_RE.search(q):
        return None
    # General definitions such as "what is APR?" go to the model.
    if _DEFINITION_RE.search(q) and not _PERSONAL_RE.search(q):
        return None
    for pattern, builder in _ROUTES:
        if pattern.search(q):
            return builder
    return None


def parse_payoff(question: str) -> str | None:
    """Answer payoff questions that give a balance, APR, and monthly payment."""
    q = question.lower()
    if not _PAYOFF_RE.search(q):
        return None
    percent = _PERCENT_RE.search(q)
    amounts = _DOLLARS_RE.findall(q)
    if not percent or len(amounts) < 2:
        return None

    monthly = _MONTHLY_RE.search(q)
    if monthly:
        payment_text = monthly.group(1)
        others = _DOLLARS_RE.findall(q[:monthly.start()] + " " + q[monthly.end():])
        if not others:
            return None
        balance_text = others[0]
    else:
        balance_text, payment_text = amounts[0], amounts[1]

    balance = float(balance_text.replace(",", ""))
    payment = float(payment_text.replace(",", ""))
    return payoff_text(balance, float(percent.group(1)), payment)