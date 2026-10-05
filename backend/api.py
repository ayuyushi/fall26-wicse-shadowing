from fastapi import FastAPI
from pydantic import BaseModel
from agent import build_agent

app = FastAPI()
agent = build_agent()

class Q(BaseModel):
    user_id: str
    text: str

@app.post("/chat")
def chat(q: Q):
    r = agent.invoke({"messages": [("user", f"user_id={q.user_id}. {q.text}")]})
    return {"reply": r["messages"][-1].content}