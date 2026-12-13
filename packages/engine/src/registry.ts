import { assessActions } from './actions';
import { seasonalBaseline } from './baseline';
import { compareForecasts } from './forecast';
import { runScenario } from './scenario';
import { allocate } from './allocate';
import { revenueBridge } from './bridge';
import { accountVariances, pnl } from './pnl';
import { isFavourable, revenueVariance } from './variance';

export interface CalcSpec {
  id: string;
  name: string;
  formula: string;
  inputs: string[];
  version: string;
  methodologyRef: string;
  fn: (...args: never[]) => unknown;
}

/** Single source of truth for calculation IDs. docs/calc-registry.md is generated from this. */
export const calcRegistry: readonly CalcSpec[] = [
  {
    id: 'VAR-REV-001',
    name: 'Revenue variance',
    formula: 'actual_revenue - budget_revenue',
    inputs: ['actual_revenue (INR)', 'budget_revenue (INR)'],
    version: '1.0.0',
    methodologyRef: 'docs/methodology.md#revenue-variance',
    fn: revenueVariance,
  },
  {
    id: 'VAR-FAV-001',
    name: 'Variance favourability',
    formula: 'REVENUE: variance >= 0; COGS/OPEX: variance <= 0',
    inputs: ['account_type', 'variance (INR)'],
    version: '1.0.0',
    methodologyRef: 'docs/methodology.md#favourability',
    fn: isFavourable,
  },
  {
    id: 'VAR-REV-002',
    name: 'Revenue bridge (timing, price, volume, mix)',
    formula: 'timing + price + volume + mix = actual_revenue - budget_revenue',
    inputs: ['budget sales lines', 'actual sales lines (matched on line_key)'],
    version: '1.0.0',
    methodologyRef: 'docs/methodology.md#revenue-bridge',
    fn: revenueBridge,
  },
  {
    id: 'VAR-PNL-001',
    name: 'Operating profit',
    formula: 'revenue - other_operating_costs - operating_expenses',
    inputs: ['GL rows (one version and period selection)', 'account types'],
    version: '1.0.0',
    methodologyRef: 'docs/methodology.md#operating-profit',
    fn: pnl,
  },
  {
    id: 'VAR-OPX-001',
    name: 'Variance by account',
    formula: 'actual - budget per account; bps = round(variance / budget x 10000)',
    inputs: ['actual GL rows', 'budget GL rows', 'account types'],
    version: '1.0.0',
    methodologyRef: 'docs/methodology.md#variance-by-account',
    fn: accountVariances,
  },
  {
    id: 'ALC-INT-001',
    name: 'Exact integer allocation',
    formula:
      'largest-remainder split of an integer total across weights; parts sum exactly to the total',
    inputs: ['total (INR)', 'weights'],
    version: '1.0.0',
    methodologyRef: 'docs/methodology.md#allocation',
    fn: allocate,
  },
  {
    id: 'ACT-IMP-001',
    name: 'Corrective action impact assessment',
    formula: 'profit_gross - overlap_haircut -> x confidence -> x phasing -> - implementation_cost',
    inputs: [
      'actions (kind, potential, timeline, cost, overlap, confidence)',
      'operating profit variance',
      'assessment parameters',
    ],
    version: '1.0.0',
    methodologyRef: 'docs/methodology.md#action-impact-assessment',
    fn: assessActions,
  },
  {
    id: 'FCS-CMP-001',
    name: 'Forecast version comparison and driver attribution',
    formula: 'latest - previous = sum of drivers, reconciled month by month',
    inputs: ['monthly revenue by version', 'forecast bridge rows', 'last closed month'],
    version: '1.0.0',
    methodologyRef: 'docs/methodology.md#forecast-change-attribution',
    fn: compareForecasts,
  },
  {
    id: 'FCS-BSL-001',
    name: 'Seasonal run-rate baseline for the months still to come',
    formula:
      'baseline month = same month last year x (year-to-date actual / year-to-date last year); range from the last three months run-rate',
    inputs: ['monthly revenue, latest forecast (actuals to date)', 'prior-year monthly revenue'],
    version: '1.0.0',
    methodologyRef: 'docs/methodology.md#seasonal-baseline',
    fn: seasonalBaseline,
  },
  {
    id: 'SCN-WHI-001',
    name: 'What-if scenario on the latest forecast',
    formula: 'volume, price, material-cost and opex shocks applied to the remaining months',
    inputs: ['actuals to date', 'remaining forecast by cost line', 'shocks in basis points'],
    version: '1.0.0',
    methodologyRef: 'docs/methodology.md#what-if-scenario',
    fn: runScenario,
  },
];
