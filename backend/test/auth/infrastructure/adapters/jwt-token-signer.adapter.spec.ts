import { JwtService } from '@nestjs/jwt';
import { TokenSignerPort } from '@/auth/application/ports/token-signer.port';
import { JwtTokenSignerAdapter } from '@/auth/infrastructure/adapters/jwt-token-signer.adapter';

describe('JwtTokenSignerAdapter', () => {
  it('implements TokenSignerPort and delegates signing to JwtService', () => {
    const jwtServiceMock = {
      sign: jest.fn().mockReturnValue('signed.jwt.token'),
    } as unknown as JwtService;

    const signer = new JwtTokenSignerAdapter(jwtServiceMock);
    const payload = { sub: 'user-1', email: 'ada@contawave.dev' };

    const token = signer.sign(payload);

    expect(signer).toBeInstanceOf(TokenSignerPort);
    expect(jwtServiceMock.sign).toHaveBeenCalledWith(payload);
    expect(token).toBe('signed.jwt.token');
  });
});
