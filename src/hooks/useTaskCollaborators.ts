import { useState, useEffect, useCallback } from 'react';
import { tasksApi } from '@/lib/api/tasks';
import { useToast } from '@/hooks/use-toast';

export interface TaskCollaborator {
  id: string;
  task_id: string;
  user_id: string;
  added_at: string;
  user?: {
    id: string;
    full_name: string;
    email: string;
    avatar_url: string | null;
  };
}

export function useTaskCollaborators(taskId?: string) {
  const [collaborators, setCollaborators] = useState<TaskCollaborator[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const { toast } = useToast();

  const fetchCollaborators = useCallback(async () => {
    if (!taskId) {
      setCollaborators([]);
      return;
    }

    setLoading(true);
    try {
      const res = await tasksApi.listCollaborators(taskId);
      setCollaborators((res.collaborators as TaskCollaborator[]) || []);
    } catch (err: any) {
      console.error('Error fetching task collaborators:', err);
    } finally {
      setLoading(false);
    }
  }, [taskId]);

  useEffect(() => {
    fetchCollaborators();
  }, [fetchCollaborators]);

  const addCollaborator = async (userId: string) => {
    if (!taskId) return false;

    try {
      const res = await tasksApi.addCollaborator(taskId, userId);

      if (res.duplicate) {
        toast({
          title: 'Already a Collaborator',
          description: 'This user is already added as a collaborator on this task.',
          variant: 'default',
        });
        return false;
      }

      toast({
        title: 'Collaborator Added',
        description: 'Successfully added team member to task collaborators.',
      });
      await fetchCollaborators();
      return true;
    } catch (err: any) {
      console.error('Error adding collaborator:', err);
      toast({
        title: 'Error',
        description: err.message || 'Failed to add collaborator.',
        variant: 'destructive',
      });
      return false;
    }
  };

  const removeCollaborator = async (userId: string) => {
    if (!taskId) return false;

    try {
      await tasksApi.removeCollaborator(taskId, userId);

      toast({
        title: 'Collaborator Removed',
        description: 'Collaborator removed from task.',
      });
      await fetchCollaborators();
      return true;
    } catch (err: any) {
      console.error('Error removing collaborator:', err);
      toast({
        title: 'Error',
        description: err.message || 'Failed to remove collaborator.',
        variant: 'destructive',
      });
      return false;
    }
  };

  return {
    collaborators,
    loading,
    fetchCollaborators,
    addCollaborator,
    removeCollaborator,
  };
}
