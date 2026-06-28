FROM python:3.9-slim
WORKDIR /app

# Instal ffmpeg dan dependencies sistem lainnya untuk pemrosesan audio
RUN apt-get update && apt-get install -y ffmpeg libsndfile1 && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY main.py .
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8001"]