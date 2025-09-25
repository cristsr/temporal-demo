import { Injectable } from '@nestjs/common';
import { TypeOrmOptionsFactory, TypeOrmModuleOptions } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class DatabaseConfig implements TypeOrmOptionsFactory {
  constructor(private configService: ConfigService) {}

  createTypeOrmOptions(): TypeOrmModuleOptions {
    return {
      type: 'postgres',
      host: this.configService.get<string>('POSTGRES_HOST', 'localhost'),
      port: this.configService.get<number>('POSTGRES_PORT', 5432),
      username: this.configService.get<string>('POSTGRES_USER', 'ecommerce'),
      password: this.configService.get<string>('POSTGRES_PASSWORD', 'ecommerce123'),
      database: this.configService.get<string>('POSTGRES_DB', 'ecommerce'),
      entities: [__dirname + '/../**/*.entity{.ts,.js}'],
      synchronize: this.configService.get<string>('NODE_ENV') === 'development',
      logging: this.configService.get<string>('NODE_ENV') === 'development' ? 'all' : ['error'],
      retryAttempts: 3,
      retryDelay: 3000,
      autoLoadEntities: true,
      extra: {
        connectionLimit: 20,
        acquireTimeout: 30000,
        timeout: 30000,
      },
    };
  }
}