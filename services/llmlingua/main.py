import os
import uvicorn
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
from llmlingua import PromptCompressor

app = FastAPI(title="SaaSCheck LLMLingua-2 Compression Service", version="1.0.0")

compressor = None

def get_compressor():
    global compressor
    if compressor is None:
        print("[LLMLingua-2] Loading model 'microsoft/llmlingua-2-bert-base-multilingual-cased-meetingbank' on CPU...")
        compressor = PromptCompressor(
            model_name="microsoft/llmlingua-2-bert-base-multilingual-cased-meetingbank",
            use_llmlingua2=True,
            device_map="cpu"
        )
        print("[LLMLingua-2] Model loaded successfully!")
    return compressor

@app.on_event("startup")
def startup_event():
    print("[LLMLingua-2] Pre-warming model on service startup...")
    get_compressor()
    print("[LLMLingua-2] Pre-warming complete! Service ready for fast HTTP requests.")

class CompressRequest(BaseModel):
    prompt: str
    rate: float = 0.6

class CompressResponse(BaseModel):
    compressed_prompt: str
    original_tokens: int
    compressed_tokens: int
    savings_pct: float

@app.get("/health")
def health():
    return {
        "status": "ok",
        "service": "llmlingua-2",
        "model": "microsoft/llmlingua-2-bert-base-multilingual-cased-meetingbank"
    }

@app.post("/compress", response_model=CompressResponse)
def compress_prompt(req: CompressRequest):
    if not req.prompt or not req.prompt.strip():
        return CompressResponse(
            compressed_prompt="",
            original_tokens=0,
            compressed_tokens=0,
            savings_pct=0.0
        )

    try:
        engine = get_compressor()
        results = engine.compress_prompt(
            req.prompt,
            rate=req.rate,
            force_tokens=['\n', '?', '.', ':']
        )

        compressed_text = results.get("compressed_prompt", req.prompt)
        orig_tokens = results.get("origin_tokens", len(req.prompt.split()))
        comp_tokens = results.get("compressed_tokens", len(compressed_text.split()))

        savings_pct = 0.0
        if orig_tokens > 0:
            savings_pct = round(((orig_tokens - comp_tokens) / orig_tokens) * 100.0, 2)

        return CompressResponse(
            compressed_prompt=compressed_text,
            original_tokens=orig_tokens,
            compressed_tokens=comp_tokens,
            savings_pct=savings_pct
        )
    except Exception as e:
        print(f"[LLMLingua Error]: {e}")
        raise HTTPException(status_code=500, detail=str(e))

if __name__ == "__main__":
    port = int(os.getenv("PORT", 5001))
    print(f"[LLMLingua-2] Starting server on port {port}...")
    uvicorn.run(app, host="0.0.0.0", port=port)
