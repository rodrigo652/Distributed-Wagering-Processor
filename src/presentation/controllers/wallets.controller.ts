import {
  Controller,
  Post,
  Get,
  Body,
  Param,
  Query,
  HttpCode,
  HttpStatus,
  BadRequestException,
} from '@nestjs/common';
import { OpenWalletUseCase } from '../../application/use-cases/open-wallet.use-case';
import { GetWalletUseCase } from '../../application/use-cases/get-wallet.use-case';
import { GetLedgerUseCase } from '../../application/use-cases/get-ledger.use-case';
import { ReconcileWalletUseCase } from '../../application/use-cases/reconcile-wallet.use-case';
import { MoneyProps } from '../../domain/money/money.props';

export interface CreateWalletRequest {
  playerId: string;
  initialBalance: MoneyProps;
}

@Controller('wallets')
export class WalletsController {
  constructor(
    private readonly openWalletUseCase: OpenWalletUseCase,
    private readonly getWalletUseCase: GetWalletUseCase,
    private readonly getLedgerUseCase: GetLedgerUseCase,
    private readonly reconcileWalletUseCase: ReconcileWalletUseCase,
  ) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async createWallet(@Body() body: CreateWalletRequest) {
    if (!body || !body.playerId || !body.initialBalance) {
      throw new BadRequestException('playerId and initialBalance are required');
    }

    return await this.openWalletUseCase.execute({
      playerId: body.playerId,
      initialBalance: body.initialBalance,
    });
  }

  @Get(':walletId')
  async getWallet(@Param('walletId') walletId: string) {
    return await this.getWalletUseCase.execute(walletId);
  }

  @Get(':walletId/ledger')
  async getLedger(
    @Param('walletId') walletId: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    const parsedLimit = limit ? parseInt(limit, 10) : 50;
    return await this.getLedgerUseCase.execute({
      walletId,
      cursor,
      limit: isNaN(parsedLimit) ? 50 : parsedLimit,
    });
  }

  @Post(':walletId/reconciliation')
  @HttpCode(HttpStatus.OK)
  async reconcileWallet(@Param('walletId') walletId: string) {
    return await this.reconcileWalletUseCase.execute(walletId);
  }
}

