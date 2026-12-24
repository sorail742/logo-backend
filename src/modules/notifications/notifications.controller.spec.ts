import { NotificationsController } from './notifications.controller';

describe('NotificationsController lecture', () => {
  it('tout marquer comme lu ne touche que les non lues de l’utilisateur', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 3 });
    const controller = new NotificationsController({
      notification: { updateMany },
    } as never);

    await expect(controller.readAll({ id: 'u1' } as never)).resolves.toEqual({ updated: 3 });
    expect(updateMany).toHaveBeenCalledTimes(1);
    const arg = updateMany.mock.calls[0][0] as {
      where: Record<string, unknown>;
      data: { readAt: unknown };
    };
    expect(arg.where).toEqual({ userId: 'u1', readAt: null });
    expect(arg.data.readAt).toBeInstanceOf(Date);
  });

  it('lecture unitaire et lecture totale jamais servies depuis un cache', () => {
    for (const handler of [
      NotificationsController.prototype.read,
      NotificationsController.prototype.readAll,
    ]) {
      const headers = Reflect.getMetadata('__headers__', handler) as {
        name: string;
        value: string;
      }[];
      expect(headers).toContainEqual({ name: 'Cache-Control', value: 'private, no-store' });
    }
  });
});
