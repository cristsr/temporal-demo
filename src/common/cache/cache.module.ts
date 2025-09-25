import { DynamicModule, Module } from '@nestjs/common';
import { CacheService } from './cache.service';
import { RedisService } from './redis.service';
import { L1CacheService } from './l1-cache.service';
import { SingleFlightService } from './singleflight.service';
import { MemoryCacheService } from './memory-cache.service';
import { CacheModuleOptions } from '../../config/cache.config';

@Module({})
export class CacheModule {
  static forRootAsync(options: {
    useClass: any;
  }): DynamicModule {
    return {
      module: CacheModule,
      providers: [
        {
          provide: 'CACHE_OPTIONS',
          useFactory: async (configService: any) => {
            return configService.createCacheOptions();
          },
          inject: [options.useClass],
        },
        RedisService,
        L1CacheService,
        SingleFlightService,
        MemoryCacheService,
        CacheService,
        options.useClass,
      ],
      exports: [CacheService, RedisService, L1CacheService, SingleFlightService, MemoryCacheService],
      global: true,
    };
  }
}