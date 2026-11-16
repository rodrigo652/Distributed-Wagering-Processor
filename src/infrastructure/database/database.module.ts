import { Module, Global, OnApplicationShutdown } from '@nestjs/common';
import { MikroORM, EntityManager } from '@mikro-orm/postgresql';
import mikroOrmConfig from '../../../mikro-orm.config';

@Global()
@Module({
  providers: [
    {
      provide: MikroORM,
      useFactory: async () => {
        return await MikroORM.init(mikroOrmConfig);
      },
    },
    {
      provide: EntityManager,
      useFactory: (orm: MikroORM) => orm.em,
      inject: [MikroORM],
    },
  ],
  exports: [MikroORM, EntityManager],
})
export class DatabaseModule implements OnApplicationShutdown {
  constructor(private readonly orm: MikroORM) {}

  async onApplicationShutdown() {
    await this.orm.close();
  }
}

