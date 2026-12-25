import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { OnGatewayInit, WebSocketGateway } from '@nestjs/websockets';
import { DataSource } from 'typeorm';
import { Server } from 'socket.io';
import { randomUUID } from 'node:crypto';
import { vnDateString } from '../common/time';

type Kind = 'appointment.created' | 'appointment.checked_in' | 'session.completed' | 'desk.waitlist';
type AppointmentRef = { id: number; startAt: Date; branch: { id: number } };
type SessionRef = { id: number; appointment?: AppointmentRef | null; branch: { id: number }; createdAt: Date; startedAt?: Date | null };
type DeskAccount = { id: number; role: 'OWNER' | 'RECEPTIONIST' | 'BRANCH_MANAGER'; branchId: number | null; tokenVersion: number };

@Injectable()
export class DeskEvents {
  private server?: Server;
  private readonly logger = new Logger(DeskEvents.name);

  constructor(private readonly ds: DataSource) {}

  attach(server: Server) { this.server = server; }

  async allowed(ids: number[]): Promise<Map<number, DeskAccount>> {
    if (!ids.length) return new Map();
    const rows: DeskAccount[] = await this.ds.query(
      `SELECT a.id, a.role, e."branchId", COALESCE(a."tokenVersion", 0) AS "tokenVersion"
       FROM user_accounts a LEFT JOIN employees e ON e.id = a."employeeId"
       WHERE a.id = ANY($1::int[]) AND a.active AND NOT a."mustChangePassword"
       AND a.role IN ('OWNER','RECEPTIONIST','BRANCH_MANAGER')
       AND (a.role = 'OWNER' OR (e.id IS NOT NULL AND e.status <> 'INACTIVE' AND e."branchId" IS NOT NULL))`, [ids],
    );
    return new Map(rows.map((row) => [row.id, row]));
  }

  async publish(kind: Kind, appointment?: AppointmentRef | null, session?: SessionRef, operationId?: string) {
    try {
      if (!this.server || (!appointment && !session)) return;
      const branchId = appointment?.branch?.id ?? session?.branch?.id;
      if (!branchId) return;
      const sockets = [...this.server.of('/').sockets.values()];
      if (!sockets.length) return;
      const allowed = await this.allowed([...new Set(sockets.map((socket) => Number(socket.data.accountId)))]);
      const event = {
        eventId: randomUUID(), kind, operationId,
        branchId,
        businessDate: vnDateString(appointment?.startAt ?? session?.startedAt ?? session!.createdAt),
        appointmentId: appointment?.id, sessionId: session?.id,
      };
      for (const socket of sockets) {
        const account = allowed.get(socket.data.accountId);
        if (!account || socket.data.expires <= Date.now() || (socket.data.tokenVersion ?? 0) !== account.tokenVersion) socket.disconnect(true);
        else if (account.role === 'OWNER' || account.branchId === branchId) socket.emit('desk.changed', event);
      }
    } catch (error) {
      this.logger.warn(`Không thể gửi sự kiện ${kind}: ${error instanceof Error ? error.name : 'Error'}`);
    }
  }

  /** Thông báo ẩn danh cho lễ tân khi khách bấm yêu cầu gặp nhân viên từ Trợ lý AI (không gửi PII/nội dung chat). */
  async publishHandoff(branchId: number | null, isLoggedIn: boolean) {
    try {
      if (!this.server) return;
      const sockets = [...this.server.of('/').sockets.values()];
      if (!sockets.length) return;
      const allowed = await this.allowed([...new Set(sockets.map((socket) => Number(socket.data.accountId)))]);
      const event = {
        eventId: randomUUID(),
        kind: 'customer.handoff_requested',
        branchId,
        isLoggedIn,
        at: new Date().toISOString(),
      };
      for (const socket of sockets) {
        const account = allowed.get(socket.data.accountId);
        if (!account || socket.data.expires <= Date.now() || (socket.data.tokenVersion ?? 0) !== account.tokenVersion) socket.disconnect(true);
        else if (!branchId || account.role === 'OWNER' || account.branchId === branchId) socket.emit('desk.handoff', event);
      }
    } catch (error) {
      this.logger.warn(`Không thể gửi sự kiện handoff: ${error instanceof Error ? error.name : 'Error'}`);
    }
  }
}

@WebSocketGateway({
  path: '/api/realtime',
  transports: ['websocket'],
  allowRequest: (request, callback) => {
    const origin = request.headers.origin;
    const origins = (process.env.CORS_ORIGINS ?? 'http://localhost:5173,http://localhost:5174,http://127.0.0.1:5174').split(',').map((s) => s.trim());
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
        const claims = await this.jwt.verifyAsync<{ accountId: number; exp: number; tokenVersion?: number }>(socket.handshake.auth.token);
        const acc = Number.isInteger(claims.accountId) ? (await this.events.allowed([claims.accountId])).get(claims.accountId) : undefined;
        if (!acc || !claims.exp || (claims.tokenVersion ?? 0) !== acc.tokenVersion) {
          return next(new Error('Phiên lễ tân không hợp lệ'));
        }
        socket.data.accountId = claims.accountId;
        socket.data.tokenVersion = acc.tokenVersion;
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
