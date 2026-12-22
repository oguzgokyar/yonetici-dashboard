import {AssistantSettings} from '@/features/asistan/assistant-settings';
export default async function Page({params}:{params:Promise<{projectId:string}>}){const {projectId}=await params;return <AssistantSettings key={projectId} projectId={projectId}/>}
