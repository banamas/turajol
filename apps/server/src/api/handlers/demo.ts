/** Демо-пульт: часы, интернет, сценарии, сброс, «довезти до завода». */
import type { Services } from '../../services';
import type { EndpointHandlers } from '../route';

export function demoHandlers(s: Services) {
  return {
    demoClock: ({ body }) => s.demo.changeClock(body),
    demoInternet: ({ body }) => s.demo.setInternet(body.online),
    demoScenario: ({ body }) => s.demo.scenario(body.scenario),
    demoReset: () => {
      s.demo.reset();
      return { ok: true as const };
    },
    demoArrive: ({ params }) => s.demo.arrive(params.id),
  } satisfies Partial<EndpointHandlers>;
}
