import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AccessTokenPayload, TokenSignerPort } from '../../application/ports/token-signer.port';

@Injectable()
export class JwtTokenSignerAdapter extends TokenSignerPort {
  constructor(private readonly jwtService: JwtService) {
    super();
  }

  sign(payload: AccessTokenPayload): string {
    return this.jwtService.sign(payload);
  }
}
