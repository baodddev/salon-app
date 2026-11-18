import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { OnGatewayInit, WebSocketGateway } from '@nestjs/websockets';
import { DataSource } from 'typeorm';
import { Server } from 'socket.io';
import { randomUUID } from 'node:crypto';
import { vnDateString } from '../common/time';

type Kind = 'appointment.created' | 'appointment.checked_in' | 'session.completed';
type AppointmentRef = { id: number; startAt: Date; branch: { id: number } };
type SessionRef = { id: number; appointment?: AppointmentRef | null; branch: { id: number }; createdAt: Date; startedAt?: Date | null };

@Injectable()
export class DeskEvents {
  private server?: Server;
  private readonly logger = new Logger(DeskEvents.name);

  constructor(private readonly ds: DataSource) {}

  attach(server: Server) { this.server = server; }

  async allowed(ids: number[]): Promise<Set<number>> {
    if (!ids.length) return new Set();
    const rows: { id: number }[] = await this.ds.query(
      `SELECT a.id FROM user_accounts a JOIN employees e ON e.id = a."employeeId"
       WHERE a.id = ANY($1::int[]) AND a.active AND NOT a."mustChangePassword"
       AND a.role IN ('OWNER','RECEPTIONIST') AND e.status <> 'INACTIVE'`, [ids],
    );
    return new Set(rows.map((row) => row.id));
  }

  async publish(kind: Kind, appointment?: AppointmentRef | null, session?: SessionRef, operationId?: string) {
    try {
      if (!this.server || (!appointment && !session)) return;
      const sockets = [...this.server.of('/').sockets.values()];
      if (!sockets.length) return;
      const allowed = await this.allowed([...new Set(sockets.map((socket) => Number(socket.data.accountId)))]);
      const event = {
        eventId: randomUUID(), kind, operationId,
        branchId: appointment?.branch.id ?? session?.branch.id,
        businessDate: vnDateString(appointment?.startAt ?? session?.startedAt ?? session!.createdAt),
        appointmentId: appointment?.id, sessionId: session?.id,
      };
      for (const socket of sockets) {
        if (!allowed.has(socket.data.accountId) || socket.data.expires <= Date.now()) socket.disconnect(true);
        else socket.emit('desk.changed', event);
      }
    } catch (error) {
      this.logger.warn(`Không thể gửi sự kiện ${kind}: ${error instanceof Error ? error.name : 'Error'}`);
    }
  }
}

@WebSocketGateway({
  path: '/api/realtime',
  transports: ['websocket'],
  allowRequest: (request, callback) => {
    const origin = request.headers.origin;
    const origins = (process.env.CORS_ORIGINS ?? 'http://localhost:5174,http://127.0.0.1:5174').split(',');
    let permitted = false;
    try {
      permitted = !!origin && (origins.includes(origin) || new URL(origin).host === request.headers.host);
    } catch { /* Invalid Origin. */ }
    callback(null, permitted);
  },
})
export class DeskGateway implements OnGatewayInit {
  constructor(private readonly jwt: JwtService, private readonly events: DeskEvents) {}

  afterInit(server: Server) {
    this.events.attach(server);
    server.use(async (socket, next) => {
      try {
        const claims = await this.jwt.verifyAsync<{ accountId: number; exp: number }>(socket.handshake.auth.token);
        if (!Number.isInteger(claims.accountId) || !claims.exp
          || !(await this.events.allowed([claims.accountId])).has(claims.accountId)) {
          return next(new Error('Phiên lễ tân không hợp lệ'));
        }
        socket.data.accountId = claims.accountId;
        socket.data.expires = claims.exp * 1000;
        next();
      } catch {
        next(new Error('Phiên lễ tân không hợp lệ'));
      }
    });
    server.on('connection', (socket) => {
      const timer = setTimeout(() => socket.disconnect(true), Math.max(0, socket.data.expires - Date.now()));
      socket.once('disconnect', () => clearTimeout(timer));
    });
  }
}

@Global()
@Module({ providers: [DeskGateway, DeskEvents], exports: [DeskEvents] })
export class RealtimeModule {}
