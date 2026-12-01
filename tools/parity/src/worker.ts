import { runScenarios } from './scenarios';

export default {
  async fetch(): Promise<Response> {
    return Response.json(await runScenarios());
  },
};
