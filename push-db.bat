@echo off
setlocal

REM Read DIRECT_URL from .env.local and temporarily use it as DATABASE_URL
for /f "tokens=1,* delims==" %%a in ('findstr "^DIRECT_URL=" .env.local') do (
    set "DIRECT_URL=%%b"
)

REM Temporarily override DATABASE_URL with DIRECT_URL for the push
set "DATABASE_URL=%DIRECT_URL%"

echo Pushing schema using direct connection...
npx prisma db push --accept-data-loss

endlocal
