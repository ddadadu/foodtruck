from fastapi import APIRouter, Depends, HTTPException, status
from app.auth import create_access_token, require_admin, verify_credentials
from app.schemas import AdminUserResponse, LoginRequest, LoginResponse

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/login", response_model=LoginResponse)
def login(payload: LoginRequest) -> LoginResponse:
    """Authenticate operator credentials and issue a signed bearer token."""
    if not verify_credentials(payload.username, payload.password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="아이디 또는 비밀번호가 올바르지 않습니다.",
        )
    token = create_access_token(payload.username)
    return LoginResponse(access_token=token, username=payload.username)


@router.get("/me", response_model=AdminUserResponse)
def get_me(admin_user: str = Depends(require_admin)) -> AdminUserResponse:
    """Validate current admin bearer token."""
    return AdminUserResponse(username=admin_user)
