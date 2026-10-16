from fastapi import FastAPI
from pydantic import BaseModel
from fastapi.middleware.cors import CORSMiddleware
from agent import build_agent

app = FastAPI() # create web server app
agent = build_agent() # builds agent from agent.py
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  
    allow_methods=["*"],
    allow_headers=["*"],
)

class Q(BaseModel):
    user_id: str # defines user
    text: str # defines the message or query from the user

@app.post("/chat") # end point for handling chat requests

def chat(q: Q): # handles a chat request from the user
    r = agent.invoke({"messages": [("user", f"user_id={q.user_id}. {q.text}")]}) # invokes the agent with the user's message
    return {"reply": r["messages"][-1].content} # returns the agent's reply as a JSON object



# Run from the backend directory with: uvicorn api:app --host 0.0.0.0 --port 8000