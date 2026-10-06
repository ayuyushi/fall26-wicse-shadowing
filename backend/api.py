from fastapi import FastAPI
from pydantic import BaseModel
from agent import build_agent

app = FastAPI() # create web server app
agent = build_agent() # builds agent from agent.py

class Q(BaseModel):
    user_id: str # defines user
    text: str # defines the message or query from the user

@app.post("/chat") # end point for handling chat requests

def chat(q: Q): # handles a chat request from the user
    r = agent.invoke({"messages": [("user", f"user_id={q.user_id}. {q.text}")]}) # invokes the agent with the user's message
    return {"reply": r["messages"][-1].content} # returns the agent's reply as a JSON object



# how to run?
# 1. Install dependencies: pip install pandas numpy langchain langchain-openai fastapi uvicorn pydantic in the virtual environment
# 2. pip freeze > requirements.txt
# 3. Run the server: uvicorn api:app --reload