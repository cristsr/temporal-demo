-- Crear bases de datos necesarias
CREATE DATABASE resilience_lab;
CREATE DATABASE temporal;

-- Crear usuario temporal si no existe
DO
$do$
BEGIN
   IF NOT EXISTS (
      SELECT FROM pg_catalog.pg_roles
      WHERE  rolname = 'temporal') THEN

CREATE ROLE temporal LOGIN PASSWORD 'temporal';
END IF;
END
$do$;

-- Otorgar permisos
GRANT ALL PRIVILEGES ON DATABASE resilience_lab TO temporal;
GRANT ALL PRIVILEGES ON DATABASE temporal TO temporal;

\c resilience_lab;

-- Crear extensiones necesarias
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pg_stat_statements";
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- Configurar permisos en resilience_lab
GRANT ALL ON SCHEMA public TO temporal;
