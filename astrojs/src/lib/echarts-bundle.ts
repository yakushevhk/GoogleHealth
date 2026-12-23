/**
 * Lazily loaded selective ECharts bundle. Static imports are deliberate:
 * unlike dynamic namespace imports of echarts/* entrypoints, they preserve
 * tree-shaking, while the module itself is fetched only on first chart render.
 */
import * as echarts from 'echarts/core';
import { LineChart, BarChart } from 'echarts/charts';
import {
  GridComponent,
  TooltipComponent,
  MarkLineComponent,
  GraphicComponent,
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';

echarts.use([
  LineChart,
  BarChart,
  GridComponent,
  TooltipComponent,
  MarkLineComponent,
  GraphicComponent,
  CanvasRenderer,
]);

export { echarts };
