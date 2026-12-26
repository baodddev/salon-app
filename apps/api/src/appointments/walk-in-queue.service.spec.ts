import { NotFoundException } from '@nestjs/common';
import { WalkInQueueService } from './walk-in-queue.service';
import { QueueStatus, Role } from '../common/enums';

describe('WalkInQueueService', () => {
  const user = { id: 1, employeeId: 2, branchId: 1, role: Role.RECEPTIONIST, username: 'letan' } as any;

  function makeService(queryImpl: jest.Mock, walkInImpl = jest.fn()) {
    const update = jest.fn().mockResolvedValue({});
    const findOneBy = jest.fn().mockResolvedValue({ id: 7, name: 'Khách A', status: QueueStatus.WAITING, branch: { id: 1 } });
    const ds = { query: queryImpl, manager: { update, findOneBy } } as any;
    const appointments = { walkIn: walkInImpl } as any;
    const branches = { resolve: jest.fn() } as any;
    const audit = { log: jest.fn().mockResolvedValue(undefined) } as any;
    return { svc: new WalkInQueueService(ds, branches, audit, appointments), update, walkIn: walkInImpl, audit };
  }

  it('call() unwraps TypeORM [rows, affectedCount] tuple and updates sessionId', async () => {
    const row = { id: 7, name: 'Khách A', phone: null, serviceIds: '1,2', stylistId: null, branchId: 1 };
    const { svc, update, walkIn } = makeService(
      jest.fn().mockResolvedValue([[row], 1]),
      jest.fn().mockResolvedValue({ id: 99, code: 'PH-001' }),
    );

    const session = await svc.call(7, user);
    expect(session).toEqual({ id: 99, code: 'PH-001' });
    expect(walkIn).toHaveBeenCalledWith(expect.objectContaining({ serviceIds: [1, 2], branchId: 1, walkInName: 'Khách A' }), user);
    expect(update).toHaveBeenCalledWith(expect.anything(), 7, { sessionId: 99 });
  });

  it('call() throws NotFoundException when no WAITING row matched', async () => {
    const { svc, update } = makeService(jest.fn().mockResolvedValue([[], 0]));
    await expect(svc.call(7, user)).rejects.toThrow(NotFoundException);
    expect(update).not.toHaveBeenCalled();
  });

  it('call() rolls back row to WAITING using claimed.id when walkIn throws', async () => {
    const row = { id: 7, name: 'Khách A', phone: null, serviceIds: [1], stylistId: null, branchId: 1 };
    const { svc, update } = makeService(
      jest.fn().mockResolvedValue([[row], 1]),
      jest.fn().mockRejectedValue(new Error('Ngoài giờ')),
    );

    await expect(svc.call(7, user)).rejects.toThrow('Ngoài giờ');
    expect(update).toHaveBeenCalledWith(expect.anything(), 7, { status: QueueStatus.WAITING });
  });

  it('cancel() throws NotFoundException when concurrent call already claimed the row', async () => {
    const { svc, audit } = makeService(jest.fn().mockResolvedValue([[], 0]));
    await expect(svc.cancel(7, user)).rejects.toThrow(NotFoundException);
    expect(audit.log).not.toHaveBeenCalled();
  });
});
