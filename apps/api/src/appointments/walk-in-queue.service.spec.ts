import { NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { BranchesService } from '../branches/branches.module';
import { AuthUser } from '../common/auth.decorators';
import { QueueStatus, Role } from '../common/enums';
import { AuditService } from '../common/shared.services';
import { WalkInQueueEntry } from './appointment.entities';
import { AppointmentsService } from './appointments.service';
import { WalkInQueueService } from './walk-in-queue.service';

const deskUser: AuthUser = {
  accountId: 2,
  name: 'Lễ tân',
  role: Role.RECEPTIONIST,
  employeeId: 2,
  customerId: null,
  branchId: 1,
};

function makeService(overrides: {
  query?: jest.Mock;
  update?: jest.Mock;
  findOneBy?: jest.Mock;
  walkIn?: jest.Mock;
  log?: jest.Mock;
}) {
  const query = overrides.query ?? jest.fn();
  const update = overrides.update ?? jest.fn().mockResolvedValue(undefined);
  const findOneBy = overrides.findOneBy ?? jest.fn();
  const walkIn = overrides.walkIn ?? jest.fn();
  const log = overrides.log ?? jest.fn().mockResolvedValue(undefined);

  const ds = { query, manager: { update, findOneBy } } as unknown as DataSource;
  const branches = {} as unknown as BranchesService;
  const audit = { log } as unknown as AuditService;
  const appointments = { walkIn } as unknown as AppointmentsService;

  return {
    svc: new WalkInQueueService(ds, branches, audit, appointments),
    query,
    update,
    findOneBy,
    walkIn,
    log,
  };
}

describe('WalkInQueueService', () => {
  it('call() parses TypeORM pg [rows, count] tuple and simple-json serviceIds', async () => {
    const query = jest.fn().mockResolvedValue([
      [{ id: 7, name: 'Khách A', phone: null, serviceIds: '[1, 2]', stylistId: null, branchId: 1 }],
      1,
    ]);
    const walkIn = jest.fn().mockResolvedValue({ id: 42, code: 'PP-00042' });
    const { svc, update } = makeService({ query, walkIn });

    const session = await svc.call(7, deskUser);

    expect(session).toEqual({ id: 42, code: 'PP-00042' });
    expect(walkIn).toHaveBeenCalledWith(
      {
        serviceIds: [1, 2],
        stylistId: null,
        branchId: 1,
        customer: undefined,
        walkInName: 'Khách A',
      },
      deskUser,
    );
    expect(update).toHaveBeenCalledWith(WalkInQueueEntry, 7, { sessionId: 42 });
  });

  it('call() throws NotFoundException when UPDATE RETURNING returns [[], 0]', async () => {
    const query = jest.fn().mockResolvedValue([[], 0]);
    const { svc, walkIn, update } = makeService({ query });

    await expect(svc.call(99, deskUser)).rejects.toThrow(NotFoundException);
    expect(walkIn).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it('call() reverts entry back to WAITING using claimed.id when walkIn fails', async () => {
    const query = jest.fn().mockResolvedValue([
      [{ id: 12, name: 'Khách B', phone: '0909000111', serviceIds: '[3]', stylistId: 5, branchId: 1 }],
      1,
    ]);
    const walkIn = jest.fn().mockRejectedValue(new Error('Không đủ ghế trống'));
    const { svc, update } = makeService({ query, walkIn });

    await expect(svc.call(12, deskUser)).rejects.toThrow('Không đủ ghế trống');
    expect(update).toHaveBeenCalledWith(WalkInQueueEntry, 12, { status: QueueStatus.WAITING });
  });

  it('cancel() throws NotFoundException when concurrent update returns [[], 0]', async () => {
    const findOneBy = jest.fn().mockResolvedValue({
      id: 5,
      name: 'Khách C',
      status: QueueStatus.WAITING,
      branch: { id: 1 },
    });
    const query = jest.fn().mockResolvedValue([[], 0]);
    const { svc, log } = makeService({ findOneBy, query });

    await expect(svc.cancel(5, deskUser)).rejects.toThrow(NotFoundException);
    expect(log).not.toHaveBeenCalled();
  });

  it('cancel() logs audit when UPDATE RETURNING affects a row', async () => {
    const findOneBy = jest.fn().mockResolvedValue({
      id: 5,
      name: 'Khách C',
      status: QueueStatus.WAITING,
      branch: { id: 1 },
    });
    const query = jest.fn().mockResolvedValue([[{ id: 5 }], 1]);
    const { svc, log } = makeService({ findOneBy, query });

    await svc.cancel(5, deskUser);
    expect(log).toHaveBeenCalledWith(deskUser, 'QUEUE_CANCEL', 'WalkInQueueEntry', 5, 'Bỏ khỏi hàng chờ: Khách C');
  });
});
