import { ExecutionContext } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { JwtAuthGuard } from '@/auth/infrastructure/http/guards/jwt-auth.guard';

describe('JwtAuthGuard', () => {
  it('extends Passport AuthGuard("jwt") and delegates canActivate', async () => {
    const guard = new JwtAuthGuard();
    const basePrototype = Object.getPrototypeOf(JwtAuthGuard.prototype);
    const superSpy = jest.spyOn(basePrototype, 'canActivate').mockResolvedValue(true);

    const ctx = {} as ExecutionContext;
    const result = await guard.canActivate(ctx);

    expect(guard).toBeInstanceOf(AuthGuard('jwt'));
    expect(superSpy).toHaveBeenCalledWith(ctx);
    expect(result).toBe(true);

    superSpy.mockRestore();
  });
});
