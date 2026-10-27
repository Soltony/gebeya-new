import { Module } from '@nestjs/common';
import { AuthModule } from '#modules/auth/auth.module.js';
import { BorrowerSessionService } from './application/borrower-session.service.js';
import { SUPER_APP_IDENTITY } from './application/super-app.port.js';
import { HttpSuperAppIdentity } from './infrastructure/http-super-app.identity.js';
import { BorrowerAuthController } from './presentation/borrower-auth.controller.js';

/** Mini-app borrower sessions from super-app tokens (plus the development bypass). */
@Module({
  imports: [AuthModule],
  controllers: [BorrowerAuthController],
  providers: [
    { provide: SUPER_APP_IDENTITY, useClass: HttpSuperAppIdentity },
    BorrowerSessionService,
  ],
})
export class BorrowerAuthModule {}
