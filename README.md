# Fall26-WiCSE-Shadowing


## Run the app

Start Ollama and make sure the model configured in `backend\agent.py` is
available (`ollama pull llama3.2` for the current configuration).

In one terminal, start the backend:

```powershell
cd backend
.\venv\Scripts\Activate.ps1
uvicorn api:app --host 0.0.0.0 --port 8000
```

In another terminal, start the frontend:

```powershell
cd frontend
$env:EXPO_PUBLIC_API_URL = "http://localhost:8000"
npx expo start
```

The frontend sends chat requests to the backend's `/chat` endpoint, which
invokes the Ollama agent. For a physical phone, set `EXPO_PUBLIC_API_URL` to
the computer's LAN address (for example, `http://192.168.1.20:8000`) before
starting Expo; the phone and computer must be on the same network. Android
emulators may use `http://10.0.2.2:8000`.


feature to type and ask questions
you can have voice enabled credit scoring but also enable chat based questions
download transcript options
premade question templates are also available 
!!! sell idea as accessible financial assistant !!!
show 50% of what you wanna make
pull data from backend into the UI
say the bot is a work in progress
chat enabled with basic questions
prioritze frontend and backend connection
user authencation (?? can do this after the midterm)
what you accomplished in the midterm
what you want to accomplish in the final presentation
what you're making so far 
show what you have done so far 
