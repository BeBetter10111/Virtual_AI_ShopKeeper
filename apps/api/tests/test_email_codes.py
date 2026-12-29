"""Email verification and password reset with emailed codes."""

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from scripts.seed_store import seed


async def test_seed_adds_the_column_to_an_older_database(
    db_engine: AsyncEngine,
) -> None:
    async with db_engine.begin() as conn:
        await conn.execute(text("ALTER TABLE users DROP COLUMN email_verified_at"))
        await conn.execute(
            text(
                "INSERT INTO users (id, email, password_hash) "
                "VALUES (gen_random_uuid(), 'old@example.com', 'x')"
            )
        )
    await seed(db_engine)
    await seed(db_engine)
    async with db_engine.connect() as conn:
        rows = await conn.execute(text("SELECT email, email_verified_at FROM users"))
        assert [tuple(row) for row in rows] == [("old@example.com", None)]
