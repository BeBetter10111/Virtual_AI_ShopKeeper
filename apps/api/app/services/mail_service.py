"""Sends the account emails over SMTP."""

import asyncio
import logging
import smtplib
import ssl
from email.message import EmailMessage

from redis.asyncio import Redis

from app.core.config import Settings
from app.services import code_service
from app.services.code_service import CODE_TTL_SECONDS, CodePurpose

logger = logging.getLogger("app.mail")

SMTP_TIMEOUT_SECONDS = 10

# purpose -> (subject, Vietnamese line, English line)
_TEXTS: dict[CodePurpose, tuple[str, str, str]] = {
    "verify": (
        "Mã xác minh email / Email verification code",
        "Mã xác minh email của bạn là",
        "Your email verification code is",
    ),
    "reset": (
        "Mã đặt lại mật khẩu / Password reset code",
        "Mã đặt lại mật khẩu của bạn là",
        "Your password reset code is",
    ),
}


def build_message(
    purpose: CodePurpose, email: str, code: str, settings: Settings
) -> EmailMessage:
    subject, vietnamese, english = _TEXTS[purpose]
    minutes = CODE_TTL_SECONDS // 60
    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = settings.mail_from
    message["To"] = email
    message.set_content(
        f"{vietnamese}: {code}\n"
        f"Mã có hiệu lực trong {minutes} phút. Đừng chia sẻ mã này với bất kỳ ai.\n"
        "Nếu bạn không yêu cầu, hãy bỏ qua email này.\n\n"
        f"{english}: {code}\n"
        f"It works for {minutes} minutes. Do not share it with anyone.\n"
        "If you did not ask for it, ignore this email.\n"
    )
    return message


def _send_sync(message: EmailMessage, email: str, settings: Settings) -> None:
    host, port = settings.smtp_host, settings.smtp_port
    if settings.smtp_security == "ssl":
        smtp: smtplib.SMTP = smtplib.SMTP_SSL(
            host,
            port,
            timeout=SMTP_TIMEOUT_SECONDS,
            context=ssl.create_default_context(),
        )
    else:
        smtp = smtplib.SMTP(host, port, timeout=SMTP_TIMEOUT_SECONDS)
    with smtp:
        if settings.smtp_security == "starttls":
            smtp.starttls(context=ssl.create_default_context())
        if settings.smtp_username:
            smtp.login(settings.smtp_username, settings.smtp_password)
        # An explicit recipient: the header could be read as a list of addresses.
        smtp.send_message(message, to_addrs=[email])


async def send(message: EmailMessage, email: str, settings: Settings) -> None:
    await asyncio.to_thread(_send_sync, message, email, settings)


async def send_code(
    redis_client: Redis, purpose: CodePurpose, email: str, settings: Settings
) -> None:
    """Issue a code and mail it. Runs after the response, so failures are logged."""
    try:
        code = await code_service.issue(redis_client, purpose, email, settings)
        await send(build_message(purpose, email, code, settings), email, settings)
    except Exception as exc:
        # The type only: SMTP errors can contain the address.
        logger.error("Could not send a %s code: %s", purpose, type(exc).__name__)
