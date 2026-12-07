import type { AdapterLogger } from '../types';
import { ModbusTcpClient } from './modbus-tcp-client';

/**
 * Одно TCP-соединение на адрес устройства. Две весовые за одним шлюзом RS-485 → TCP
 * (разные unit id) и реле шлагбаума в том же шлюзе делят соединение: многие шлюзы
 * принимают только одного клиента, а очередь клиента не даёт запросам перемешаться.
 */
export class ModbusClientPool {
  private readonly clients = new Map<string, ModbusTcpClient>();

  constructor(private readonly log: AdapterLogger) {}

  /** Клиент для host:port (один на адрес). Подключение — в startAll(). */
  get(host: string, port: number): ModbusTcpClient {
    const key = `${host}:${port}`;
    let client = this.clients.get(key);
    if (!client) {
      client = new ModbusTcpClient({ host, port, log: this.log });
      this.clients.set(key, client);
    }
    return client;
  }

  startAll(): void {
    for (const client of this.clients.values()) client.start();
  }

  stopAll(): void {
    for (const client of this.clients.values()) client.stop();
    this.clients.clear();
  }
}
