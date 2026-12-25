import { ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';

/** Xác thực ID token do nút "Đăng nhập bằng Google" (Google Identity Services) trả về. */
export class GoogleVerifier {
  private readonly client = new OAuth2Client();

  async verify(credential: string): Promise<{ sub: string; email: string | null; name: string | null }> {
    const audience = process.env.GOOGLE_CLIENT_ID;
    if (!audience) throw new ServiceUnavailableException('Chưa cấu hình đăng nhập Google');
    const payload = await this.client.verifyIdToken({ idToken: credential, audience }).then((t) => t.getPayload(), () => undefined);
    if (!payload?.sub) throw new UnauthorizedException('Không xác thực được tài khoản Google');
    return { sub: payload.sub, email: payload.email_verified ? payload.email ?? null : null, name: payload.name ?? null };
  }
}
