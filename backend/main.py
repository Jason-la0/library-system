from fastapi import FastAPI, HTTPException, Path, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

app = FastAPI(
    title="圖書館系統 API",
    version="1.0.0",
    description="查詢館藏並借還書籍。available 為 true 表示可借，false 表示已借出。",
)

# 允許前端跨來源請求 (CORS)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# 覆寫 FastAPI 預設的 422 錯誤格式，使其符合 openapi.yaml 的 Error schema
@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    return JSONResponse(
        status_code=422,
        content={"detail": "請提供有效的正整數書籍編號"},
    )


# --- Pydantic 資料模型 ---
class Book(BaseModel):
    id: int = Field(..., ge=1, description="館藏中唯一的書籍編號")
    title: str = Field(..., description="書名")
    author: str = Field(..., description="作者")
    available: bool = Field(..., description="可借閱時為 true，已借出時為 false。")


class BookActionInput(BaseModel):
    book_id: int = Field(..., ge=1, description="館藏中唯一的書籍編號")


class ErrorResponse(BaseModel):
    detail: str = Field(..., description="錯誤原因")


# --- 記憶體館藏資料（重新啟動後會重設） ---
books_db: list[dict] = [
    {"id": 1, "title": "軟體工程", "author": "Ian Sommerville", "available": True},
    {"id": 2, "title": "Clean Code", "author": "Robert C. Martin", "available": True},
    {"id": 3, "title": "演算法導論", "author": "Thomas H. Cormen", "available": False},
]


def find_book(book_id: int) -> dict | None:
    for book in books_db:
        if book["id"] == book_id:
            return book
    return None


# --- API 路由 ---
@app.get(
    "/books",
    operation_id="listBooks",
    summary="查詢所有書籍",
    response_model=list[Book],
)
def list_books():
    return books_db


@app.get(
    "/books/{id}",
    operation_id="getBook",
    summary="查詢指定書籍",
    response_model=Book,
    responses={
        404: {"model": ErrorResponse, "description": "查無指定編號的書籍。"},
        422: {"model": ErrorResponse, "description": "缺少必要資料，或書籍編號不符合正整數格式。"},
    },
)
def get_book(id: int = Path(..., ge=1, description="書籍編號")):
    book = find_book(id)
    if not book:
        raise HTTPException(status_code=404, detail="找不到指定的書籍")
    return book


@app.post(
    "/borrow",
    operation_id="borrowBook",
    summary="借閱書籍",
    response_model=Book,
    responses={
        404: {"model": ErrorResponse, "description": "查無指定編號的書籍。"},
        409: {"model": ErrorResponse, "description": "這本書已借出，無法重複借閱。"},
        422: {"model": ErrorResponse, "description": "缺少必要資料，或書籍編號不符合正整數格式。"},
    },
)
def borrow_book(payload: BookActionInput):
    book = find_book(payload.book_id)
    if not book:
        raise HTTPException(status_code=404, detail="找不到指定的書籍")
    if not book["available"]:
        raise HTTPException(status_code=409, detail="書籍已借出")

    book["available"] = False
    return book


@app.post(
    "/return",
    operation_id="returnBook",
    summary="歸還書籍",
    response_model=Book,
    responses={
        404: {"model": ErrorResponse, "description": "查無指定編號的書籍。"},
        409: {"model": ErrorResponse, "description": "這本書目前沒有借出，無法辦理歸還。"},
        422: {"model": ErrorResponse, "description": "缺少必要資料，或書籍編號不符合正整數格式。"},
    },
)
def return_book(payload: BookActionInput):
    book = find_book(payload.book_id)
    if not book:
        raise HTTPException(status_code=404, detail="找不到指定的書籍")
    if book["available"]:
        raise HTTPException(status_code=409, detail="書籍尚未借出")

    book["available"] = True
    return book