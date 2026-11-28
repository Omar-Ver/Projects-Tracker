-- =====================================================================
-- One-time database setup for PO Workforce Manager (PostgreSQL 14+).
-- Run as the PostgreSQL administrator, e.g.:
--   Windows:  "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -f create-database.sql
--   Linux:    sudo -u postgres psql -f create-database.sql
--
-- BEFORE RUNNING: replace CHANGE-ME-to-a-strong-password below with a real password
-- and keep it somewhere safe (you will put it in DB_PASSWORD).
--
-- You do NOT create any tables yourself: the application creates and upgrades
-- them automatically (Flyway) every time it starts.
-- =====================================================================

CREATE USER poms WITH PASSWORD 'CHANGE-ME-to-a-strong-password';

CREATE DATABASE poms
    OWNER poms
    ENCODING 'UTF8'
    TEMPLATE template0;

\connect poms

-- PostgreSQL 15+ no longer lets ordinary users create tables in "public" by default.
GRANT ALL ON SCHEMA public TO poms;
