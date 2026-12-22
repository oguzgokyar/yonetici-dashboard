import {DashboardShell} from '@/components/layout/dashboard-shell';
import {AssistantSettings} from '@/features/asistan/assistant-settings';
export default async function Page({params}:{params:Promise<{projectId:string}>}){const {projectId}=await params;return <DashboardShell projectId={projectId} title="Asistan" eyebrow="Marka ayarları"><AssistantSettings key={projectId} projectId={projectId}/></DashboardShell>}
