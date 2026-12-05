import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
import type { Request, Response } from 'express';
import { AuthenticatedUser, CurrentUser } from '../../common/auth/auth.decorators';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { UploadsService } from './uploads.service';

export class UploadReceiptDto {
  @ApiPropertyOptional({ example: 'voucher-nov.pdf' })
  @IsOptional()
  @IsString()
  fileName?: string;

  @ApiProperty({ example: 'image/jpeg' })
  @IsString()
  mimeType: string;

  @ApiProperty({ description: 'Base64 string or Data URL (max 5 MB)' })
  @IsString()
  dataBase64: string;
}

@ApiTags('Document & Receipt Attachments')
@Controller('uploads')
export class UploadsController {
  constructor(private readonly uploadsService: UploadsService) {}

  @Post('receipt')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary:
      'Upload a receipt/voucher attachment (JPG, PNG, WEBP, PDF up to 5 MB) to S3/R2 or signed local storage',
  })
  uploadReceipt(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @Body() dto: UploadReceiptDto,
  ) {
    const protocol = req.headers['x-forwarded-proto'] || req.protocol || 'http';
    const host = req.headers['x-forwarded-host'] || req.get('host');
    const apiBaseUrl = host ? `${protocol}://${host}` : undefined;

    return this.uploadsService.uploadReceipt({
      organizationId: user.organizationId,
      fileName: dto.fileName,
      mimeType: dto.mimeType,
      dataBase64: dto.dataBase64,
      apiBaseUrl,
    });
  }

  @Get('files/:orgId/:fileName')
  @ApiOperation({ summary: 'Serve a signature-verified local receipt attachment' })
  async getLocalReceipt(
    @Param('orgId') orgId: string,
    @Param('fileName') fileName: string,
    @Query('sig') sig: string,
    @Res() res: Response,
  ) {
    const { buffer, contentType } = await this.uploadsService.readLocalReceipt(
      orgId,
      fileName,
      sig || '',
    );
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.send(buffer);
  }
}
