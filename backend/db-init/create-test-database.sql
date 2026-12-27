-- Runs once, when the docker-compose Postgres volume is first created: a separate database
-- for the backend tests, which empty it freely (see backend/tests/conftest.py).
CREATE DATABASE encounter_test;
