// Build reference: which Keenon API fields feed which widget.

import { DataTable, useCsvTable } from '../components/DataTable.jsx';
import { Card, Note } from '../components/ui.jsx';

const M = [
  ['A · Robot master', 'Robot ID, name, model, store/site', 'Site and robot filters, fleet table, every drill-down', 'Available'],
  ['B · Connectivity', 'onlineStatus, uptime %', 'Active / inactive KPIs, connectivity report', 'Available'],
  ['C · Operating status', 'hardwareState, globalState, mainState, subState, childState', 'Status pills, cleaning / idle / charging / fault KPIs, map indicators', 'Enum values to confirm'],
  ['D · Battery', 'Battery %, charging flag, charging cycles, low-battery stops', 'Battery KPI, battery report', 'Available'],
  ['E · Maps and areas', 'mapId, floor, area IDs, area names', 'Floor map, zone drill-down, coverage report', 'Floor-plan image and scale to confirm'],
  ['F · Live location', 'positionX, positionY', 'Robot markers and cleaning trail on the map', 'Coordinate origin to confirm'],
  ['G · Cleaning logs', 'Tasks completed, duration, area, history', 'Cleaning performance, robot scorecard', 'Field names to confirm'],
  ['H · Task commands', 'Start, stop, scheduled, completed, stopped', 'Upcoming tasks, task and schedule reports', 'Available'],
  ['I · Faults', 'Abnormal states over time, fault count, downtime', 'Fault report, MTBF and MTTR', 'Fault code list to confirm'],
].map((x) => ({ id: x[0], x }));
const X = [
  ['Area cleaned and m²/h productivity', 'Cleaning logs', 'Shown'], ['Labour hours saved', 'Area ÷ agreed manual rate', 'Shown, rate is an assumption'],
  ['MTBF and MTTR', 'Fault events', 'Shown'], ['Robot performance score', 'Composite of four KPIs', 'Shown, weights adjustable'],
  ['Fresh water, sewage and dust bag levels', 'Robot status', 'Water tanks page'], ['Remaining life of each component', 'Robot component counters', 'Component lifecycle page'],
  ['AMC and CMC contracts', 'Contract records, not the robot API', 'Contracts page'], ['SLA adherence by zone', 'Coverage against contract frequency', 'Suggested'],
  ['Cost per m² and ROI', 'Area with contract cost inputs', 'Suggested'], ['Alert rules and escalation', 'Low battery, fault open over 15 min, missed task', 'Suggested'],
].map((x) => ({ id: x[0], x }));

export function DataMap() {
  const t = useCsvTable();
  return (
    <>
      <Card title="Keenon data to dashboard mapping" sub="What the production build needs from the Keenon API for each widget" extra={t.csv}>
        <DataTable tableRef={t.ref} rows={M} cols={[
          { h: 'Dataset', f: ({ x }) => <b>{x[0]}</b> }, { h: 'Fields', f: ({ x }) => x[1] }, { h: 'Used in', f: ({ x }) => x[2] }, { h: 'Status', f: ({ x }) => x[3] }]} />
      </Card>
      <Card title="Additional KPIs and insights" sub="Beyond the original requirement list">
        <DataTable rows={X} cols={[{ h: 'Metric', f: ({ x }) => <b>{x[0]}</b> }, { h: 'Source', f: ({ x }) => x[1] }, { h: 'In this build', f: ({ x }) => x[2] }]} />
      </Card>
      <Note>
        This dashboard is view-only: it reads robot data but sends no commands to robots (open question in the BRD).
        In mock mode every figure is generated sample data, and the state values in robot panels are placeholders until Keenon confirms the real enumerations.
      </Note>
    </>
  );
}
