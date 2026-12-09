import { BarChart, LineChart } from 'echarts/charts'
import { GridComponent, LegendComponent, MarkPointComponent, TooltipComponent, DataZoomComponent } from 'echarts/components'
import * as echarts from 'echarts/core'
import { CanvasRenderer } from 'echarts/renderers'

echarts.use([BarChart, LineChart, GridComponent, LegendComponent, TooltipComponent, MarkPointComponent, DataZoomComponent, CanvasRenderer])

export { echarts }
export const COLORS = { smile: '#ff4f9a', smileSoft: '#ffc2dc', pure: '#1fbf75', cool: '#2d9cf0', ink: '#2b2d42', soft: '#6b7089', warn: '#f5a524' }
