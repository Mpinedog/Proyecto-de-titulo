-- CreateTable
CREATE TABLE "bedrock_models" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "model_id" TEXT NOT NULL,
    "region" TEXT,
    "price_input" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "price_output" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "supports_images" BOOLEAN NOT NULL DEFAULT true,
    "document_mode" TEXT NOT NULL DEFAULT 'texto',
    "supports_tools" BOOLEAN NOT NULL DEFAULT false,
    "supports_temperature" BOOLEAN NOT NULL DEFAULT true,
    "max_output_tokens" INTEGER NOT NULL DEFAULT 8000,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "last_test_at" TIMESTAMP(3),
    "last_test_ok" BOOLEAN,
    "last_test_message" TEXT,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bedrock_models_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "bedrock_models_key_key" ON "bedrock_models"("key");

