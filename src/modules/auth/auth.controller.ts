import {
  Body,
  Controller,
  Header,
  HttpCode,
  HttpStatus,
  NotImplementedException,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import type { AuthUser } from '../../common/auth-user';
import { CurrentUser, Public } from '../../common/decorators';
import { PrismaService } from '../../common/prisma/prisma.service';
import { toUserDto, USER_SELECT } from '../users/user.presenter';
import { cleanBackupCodes, toSessionDto, toTotpSetupDto } from './auth.presenter';
import { AuthService } from './auth.service';
import {
  ForgotPasswordDto,
  GoogleLoginDto,
  LoginDto,
  OtpRequestDto,
  OtpVerifyDto,
  RegisterDto,
  ResetPasswordDto,
  TokenDto,
  TotpCodeDto,
} from './dto/auth.dto';
import { refreshCookieOptions, RefreshCookieSameSite } from './refresh-cookie.util';
import { IssuedSession, SessionMeta, SessionService } from './session.service';

const REFRESH_COOKIE = 'refresh_token';

@ApiTags('auth')
@Throttle({ default: { limit: 10, ttl: 60_000 } }) // 10 requêtes/min sur l'authentification (§13.1)
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  @Public()
  @Post('register')
  @Header('Cache-Control', 'private, no-store')
  async register(
    @Body() dto: RegisterDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.respond(res, await this.auth.register(dto, meta(req)));
  }

  @Public()
  @Post('login')
  @Header('Cache-Control', 'private, no-store')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.respond(res, await this.auth.login(dto, meta(req)));
  }

  @Public()
  @Post('google')
  @Header('Cache-Control', 'private, no-store')
  @HttpCode(HttpStatus.OK)
  async google(
    @Body() dto: GoogleLoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.respond(res, await this.auth.loginWithGoogle(dto.idToken, dto.totpCode, meta(req)));
  }

  // Appelée à chaque ouverture de page du front : limite générale (60/min) plutôt que 10/min.
  // Le jeton de rafraîchissement (256 bits, à usage unique) ne se devine pas par essais.
  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('refresh')
  @Header('Cache-Control', 'private, no-store')
  @HttpCode(HttpStatus.OK)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    if (!token) throw new UnauthorizedException('Session absente');
    return this.respond(res, await this.sessions.rotate(token, meta(req)));
  }

  @ApiBearerAuth()
  @Post('logout')
  @Header('Cache-Control', 'private, no-store')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    if (token) await this.sessions.revoke(token);
    // Mêmes attributs qu'à la pose, sinon le navigateur peut garder le cookie.
    res.clearCookie(REFRESH_COOKIE, this.cookieOptions());
  }

  @Public()
  @Post('email/verify')
  @Header('Cache-Control', 'private, no-store')
  @HttpCode(HttpStatus.NO_CONTENT)
  verifyEmail(@Body() dto: TokenDto) {
    return this.auth.verifyEmail(dto.token);
  }

  @Public()
  @Post('password/forgot')
  @Header('Cache-Control', 'private, no-store')
  @HttpCode(HttpStatus.ACCEPTED)
  async forgot(@Body() dto: ForgotPasswordDto) {
    await this.auth.forgotPassword(dto.email);
    return { message: 'Si un compte existe, un e-mail vient de partir.' };
  }

  @Public()
  @Post('password/reset')
  @Header('Cache-Control', 'private, no-store')
  @HttpCode(HttpStatus.NO_CONTENT)
  reset(@Body() dto: ResetPasswordDto) {
    return this.auth.resetPassword(dto.token, dto.password);
  }

  @ApiBearerAuth()
  @Post('2fa/setup')
  @Header('Cache-Control', 'private, no-store')
  async setupTotp(@CurrentUser() user: AuthUser) {
    const { secret, otpauthUrl } = await this.auth.setupTotp(user.id);
    return toTotpSetupDto(secret, otpauthUrl);
  }

  @ApiBearerAuth()
  @Post('2fa/verify')
  @Header('Cache-Control', 'private, no-store')
  @HttpCode(HttpStatus.OK)
  async verifyTotp(
    @CurrentUser() user: AuthUser,
    @Body() dto: TotpCodeDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { session, backupCodes } = await this.auth.confirmTotp(user.id, dto.code, meta(req));
    return { ...(await this.respond(res, session)), backupCodes: cleanBackupCodes(backupCodes) };
  }

  /** CPT-03 (Devrait) : en attente du choix du prestataire SMS. */
  @Public()
  @Post('otp/request')
  @Header('Cache-Control', 'private, no-store')
  otpRequest(@Body() _dto: OtpRequestDto) {
    throw new NotImplementedException('Connexion par SMS pas encore disponible');
  }

  @Public()
  @Post('otp/verify')
  @Header('Cache-Control', 'private, no-store')
  otpVerify(@Body() _dto: OtpVerifyDto) {
    throw new NotImplementedException('Connexion par SMS pas encore disponible');
  }

  private cookieOptions() {
    const sameSite = this.config.getOrThrow<RefreshCookieSameSite>('REFRESH_COOKIE_SAMESITE');
    return refreshCookieOptions(sameSite, this.config.get<string>('NODE_ENV'));
  }

  /** Pose le cookie de rafraîchissement et renvoie le jeton d'accès avec le profil (type Session du front). */
  private async respond(res: Response, session: IssuedSession) {
    res.cookie(REFRESH_COOKIE, session.refreshToken, {
      ...this.cookieOptions(),
      expires: session.refreshExpiresAt,
    });
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: session.userId }, select: USER_SELECT });
    return toSessionDto(session.accessToken, toUserDto(user));
  }
}

function meta(req: Request): SessionMeta {
  return { ip: req.ip, userAgent: req.headers['user-agent'] };
}
