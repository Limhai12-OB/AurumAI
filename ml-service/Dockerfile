FROM python:3.12-slim

# libgomp is required by the XGBoost wheel.
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 && rm -rf /var/lib/apt/lists/*

WORKDIR /srv
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app app

ENV ML_ARTIFACT_DIR=/artifacts PYTHONUNBUFFERED=1 MPLCONFIGDIR=/tmp/matplotlib
EXPOSE 8000
# Serving only. Training, evaluation and promotion are explicit CLI steps (python -m app.cli ...).
CMD ["uvicorn", "app.api.main:app_factory", "--factory", "--host", "0.0.0.0", "--port", "8000"]
