from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
import os
import numpy as np
import librosa
import tensorflow_hub as hub

app = FastAPI()

print("Mengunduh dan memuat Model YAMNet...")
yamnet_model = hub.load('https://tfhub.dev/google/yamnet/1')
class_map_path = yamnet_model.class_map_path().numpy()
class_names = [line.decode('utf-8').split(',')[2].strip('"') for line in open(class_map_path, 'rb').readlines()[1:]]
print("✅ Model YAMNet Siap!")

class AudioRequest(BaseModel):
    filename: str

@app.post("/analyze/anomaly")
async def analyze_anomaly(request: AudioRequest):
    file_path = os.path.join("/app/shared_audio", request.filename)
    
    if not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="File tidak ditemukan")
        
    try:
        # Load audio (YAMNet wajib 16kHz Mono)
        wav_data, sr = librosa.load(file_path, sr=16000, mono=True)
        scores, embeddings, spectrogram = yamnet_model(wav_data)
        
        # Ambil skor tertinggi di sepanjang durasi
        max_scores = np.max(scores, axis=0)
        
        # Urutkan seluruh 521 kelas dari yang paling meyakinkan ke terendah
        top_indices = np.argsort(max_scores)[::-1][:5]
        
        raw_diagnostics = []
        anomalies = []
        # Tambahkan "pig", "animal", dan "livestock" ke dalam daftar ancaman
        target_classes = ["chainsaw", "elephant", "gunshot", "explosion", "tools", "pig", "animal", "livestock"]
        
        print(f"\n➔ [DIAGNOSIS YAMNET] Top 5 yang didengar AI untuk {request.filename}:")
        for idx in top_indices:
            class_name = class_names[idx]
            score = float(max_scores[idx])
            print(f"   - {class_name}: {round(score * 100, 2)}%")
            
            raw_diagnostics.append({"class": class_name, "confidence": round(score, 3)})
            
            # Cek apakah masuk dalam target security kebun
            if any(target in class_name.lower() for target in target_classes):
                anomalies.append({"type": class_name, "confidence": round(score, 3)})
        
        # Jika target tidak ketemu, kita kembalikan raw_diagnostics agar Anda bisa lihat hasilnya di Postman/Curl
        return {
            "status": "success", 
            "anomalies": anomalies,
            "debug_top_5_predictions": raw_diagnostics
        }
        
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))