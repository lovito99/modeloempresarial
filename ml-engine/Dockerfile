FROM python:3.12-slim
WORKDIR /app
ENV OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 PYTHONUNBUFFERED=1
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 && rm -rf /var/lib/apt/lists/*
COPY ml-engine/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY ml-engine .
COPY backtesting backtesting
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000"]
