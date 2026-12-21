import { Injectable } from '@nestjs/common';

export abstract class Clock {
  abstract now(): Date;
}

@Injectable()
export class SystemClock extends Clock {
  now(): Date {
    return new Date();
  }
}

export class FixedClock extends Clock {
  private current: Date;

  constructor(now: Date) {
    super();
    this.current = new Date(now.getTime());
  }

  now(): Date {
    return new Date(this.current.getTime());
  }

  setNow(now: Date): void {
    this.current = new Date(now.getTime());
  }

  advance(milliseconds: number): void {
    this.current = new Date(this.current.getTime() + milliseconds);
  }
}
