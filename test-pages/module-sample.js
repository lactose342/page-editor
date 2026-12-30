class BaseService {
  constructor(prefix) {
    this.prefix = prefix;
  }
}

class GreetingService extends BaseService {
  constructor(prefix) {
    super(prefix);
    this.calls = 0;
  }

  async greet(name) {
    this.calls++;
    const label = await Promise.resolve(`${this.prefix}: Hello, ${name}! (#${this.calls})`);
    return label;
  }
}

const service = new GreetingService('LiveEditor');

export async function runModuleDemo(name) {
  const msg = await service.greet(name);
  console.info('Module greeting:', msg);
  return { msg, calls: service.calls };
}

window.runModuleDemo = runModuleDemo;
