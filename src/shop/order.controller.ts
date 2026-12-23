import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Roles } from '../auth/auth.decorators.js';
import {
  CancelOrderDto,
  CreateOrderDto,
  ListOrdersDto,
  OrderDto,
  OrderPageDto,
  OrderParamsDto,
} from './order.contracts.js';
import { OrderService } from './order.service.js';
import { OrderReader } from './order-reader.service.js';

// Clients buy; everyone may sell. The services check which side of the order the caller is on.
@Roles('client', 'hairdresser', 'salon_owner')
@ApiTags('orders')
@Controller('products/orders')
export class OrderController {
  constructor(
    private readonly orders: OrderService,
    private readonly reader: OrderReader,
  ) {}

  @Roles('client')
  @Post()
  @ZodSerializerDto(OrderDto)
  @ApiCreatedResponse({ type: OrderDto })
  place(@CurrentUser() user: CurrentUserData, @Body() body: CreateOrderDto): Promise<OrderDto> {
    return this.orders.place(user.userId, body);
  }

  @Roles('client')
  @Get('my')
  @ZodSerializerDto(OrderPageDto)
  @ApiOkResponse({ type: OrderPageDto })
  listMine(
    @CurrentUser() user: CurrentUserData,
    @Query() query: ListOrdersDto,
  ): Promise<OrderPageDto> {
    return this.reader.list('buyerId', user.userId, query);
  }

  @Get('incoming')
  @ZodSerializerDto(OrderPageDto)
  @ApiOkResponse({ type: OrderPageDto })
  listIncoming(
    @CurrentUser() user: CurrentUserData,
    @Query() query: ListOrdersDto,
  ): Promise<OrderPageDto> {
    return this.reader.list('sellerId', user.userId, query);
  }

  @Get(':orderId')
  @ZodSerializerDto(OrderDto)
  @ApiOkResponse({ type: OrderDto })
  getById(
    @CurrentUser() user: CurrentUserData,
    @Param() { orderId }: OrderParamsDto,
  ): Promise<OrderDto> {
    return this.reader.one(user.userId, orderId);
  }

  @Post(':orderId/confirm')
  @HttpCode(200)
  @ZodSerializerDto(OrderDto)
  @ApiOkResponse({ type: OrderDto })
  confirm(
    @CurrentUser() user: CurrentUserData,
    @Param() { orderId }: OrderParamsDto,
  ): Promise<OrderDto> {
    return this.orders.confirm(user.userId, orderId);
  }

  @Post(':orderId/ready')
  @HttpCode(200)
  @ZodSerializerDto(OrderDto)
  @ApiOkResponse({ type: OrderDto })
  ready(
    @CurrentUser() user: CurrentUserData,
    @Param() { orderId }: OrderParamsDto,
  ): Promise<OrderDto> {
    return this.orders.ready(user.userId, orderId);
  }

  @Post(':orderId/deliver')
  @HttpCode(200)
  @ZodSerializerDto(OrderDto)
  @ApiOkResponse({ type: OrderDto })
  deliver(
    @CurrentUser() user: CurrentUserData,
    @Param() { orderId }: OrderParamsDto,
  ): Promise<OrderDto> {
    return this.orders.deliver(user.userId, orderId);
  }

  @Post(':orderId/cancel')
  @HttpCode(200)
  @ZodSerializerDto(OrderDto)
  @ApiOkResponse({ type: OrderDto })
  cancel(
    @CurrentUser() user: CurrentUserData,
    @Param() { orderId }: OrderParamsDto,
    @Body() { reason }: CancelOrderDto,
  ): Promise<OrderDto> {
    return this.orders.cancel(user.userId, orderId, reason);
  }
}
