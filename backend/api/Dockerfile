FROM python:3.11-slim

WORKDIR /app

# Install shared package first
COPY backend/shared/ /app/shared/
RUN pip install --no-cache-dir /app/shared/

# Install backend-api
COPY backend/api/ /app/backend-api/
RUN pip install --no-cache-dir /app/backend-api/

WORKDIR /app/backend-api

EXPOSE 8080

CMD ["uvicorn", "src.main:app", "--host", "0.0.0.0", "--port", "8080"]
