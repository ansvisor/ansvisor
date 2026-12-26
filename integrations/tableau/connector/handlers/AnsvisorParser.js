// Turns one API response into its Tableau tables (see lib/ansvisor.mjs
// mapResponse). competitor-comparison fills two tables from one response.
import { Parser } from '@tableau/taco-toolkit/handlers';
import { mapResponse } from '../lib/ansvisor.mjs';

export default class AnsvisorParser extends Parser {
  parse(fetcherResult, { dataContainer, handlerInput }) {
    const containerBuilder = Parser.createContainerBuilder(dataContainer);
    for (const table of mapResponse(handlerInput.data, fetcherResult)) {
      const { isNew, tableBuilder } = containerBuilder.getTable(table.name);
      if (isNew) {
        tableBuilder.setId(table.id);
        tableBuilder.addColumnHeaders(table.columns);
      }
      if (table.rows.length > 0) tableBuilder.addRows(table.rows);
    }
    return containerBuilder.getDataContainer();
  }
}
