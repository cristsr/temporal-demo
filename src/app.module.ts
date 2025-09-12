import { Module } from '@nestjs/common';
import { OrderController } from './controllers/order.controller';
import { ActivityController } from './controllers/activity.controller';
import { TemporalService } from './services/temporal.service';
import {PaymentController} from "./controllers/payment.controller";

@Module({
  imports: [],
  controllers: [PaymentController, OrderController, ActivityController],
  providers: [TemporalService],
})
export class AppModule {}
