from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
import os
from birdnetlib import Recording
from birdnetlib.analyzer import Analyzer
from datetime import datetime

app = FastAPI()
print("Loading BirdNET Model...")
analyzer = Analyzer()
print("✅ BirdNET Model Ready!")

class AudioRequest(BaseModel):
    filename: str

@app.post("/analyze/bird")
async def analyze_bird(request: AudioRequest):
    file_path = os.path.join("/app/shared_audio", request.filename)
    
    if not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="File tidak ditemukan")
    
    try:
        recording = Recording(
            analyzer,
            file_path,
            # matikan filter lokasi untuk melacak jenis spesifik yang dibaca AI
            date=datetime.now(),
            min_conf=0.05 # Turunkan drastis ke 5% khusus untuk debugging data mentah
        )
        recording.analyze()
        
        print(f"\n➔ [DIAGNOSIS BIRDNET] Hasil tebakan burung mentah: {recording.detections}")
        
        detections = []
        for bird in recording.detections:
            detections.append({
                "scientific_name": bird['scientific_name'],
                "common_name": bird['common_name'],
                "confidence": round(bird['confidence'], 3)
            })
            
        return {"status": "success", "birds": detections}
        
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))