from pydantic import BaseModel


class OtpRequestBody(BaseModel):
    phone: str


class OtpVerifyBody(BaseModel):
    phone: str
    otp: str


class StaffLoginBody(BaseModel):
    email: str
    password: str
