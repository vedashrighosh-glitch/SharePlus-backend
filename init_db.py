import os
from pathlib import Path

import psycopg2
from dotenv import load_dotenv


def create_users_table():
    # Load environment settings from the .env file beside this script.
    env_file = Path(__file__).resolve().parent / ".env"
    load_dotenv(dotenv_path=env_file)

    database_url = os.getenv("DATABASE_URL")
    if not database_url:
        print("Error: DATABASE_URL is missing from the .env file.")
        return False

    connection = None

    try:
        connection = psycopg2.connect(database_url)

        # The connection context commits on success and rolls back on error.
        with connection:
            with connection.cursor() as cursor:
                cursor.execute(
                    """
                    CREATE TABLE IF NOT EXISTS users (
                        id SERIAL PRIMARY KEY,
                        full_name VARCHAR(100) NOT NULL,
                        username VARCHAR(50) UNIQUE NOT NULL,
                        email VARCHAR(255) UNIQUE NOT NULL,
                        password_hash TEXT NOT NULL,
                        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                    )
                    """
                )

        print("Success: users table created or already exists.")
        return True
    except psycopg2.Error:
        # Do not print the exception because it may contain connection details.
        print("Database error: Could not create the users table.")
        return False
    finally:
        if connection is not None:
            connection.close()


if __name__ == "__main__":
    if not create_users_table():
        raise SystemExit(1)