-- Pregunta de puntos extra: suma al puntaje pero no al máximo de la evaluación.
ALTER TABLE "rubric_criteria" ADD COLUMN "is_bonus" BOOLEAN NOT NULL DEFAULT false;
