import { useState, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { analyticsApi } from "@/lib/api/analytics";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import {
  Skill,
  EmployeeSkill,
  ProjectSkillRequirement,
  SkillEvaluation,
  ProficiencyLevel,
  SkillCategory,
  ResourceRecommendation,
  SkillMatchDetail,
} from "@/types/skills";

// Fallback seed skills in case database tables are newly created or empty
const SEED_SKILLS: Skill[] = [
  { id: "sk-1", name: "React.js / Frontend", category: "Technical", description: "UI Component design, state management & React hooks." },
  { id: "sk-2", name: "Node.js / Express", category: "Technical", description: "REST API development & backend architecture." },
  { id: "sk-3", name: "PostgreSQL / SQL", category: "Technical", description: "Database schema design, queries, and optimization." },
  { id: "sk-4", name: "TypeScript", category: "Technical", description: "Static typing, generics, and strict TypeScript patterns." },
  { id: "sk-5", name: "UI/UX Design & Figma", category: "Tools", description: "Wireframing, prototyping, and design systems." },
  { id: "sk-6", name: "Project Management", category: "Domain", description: "Agile, Scrum, sprint planning, and task tracking." },
  { id: "sk-7", name: "SQA & Automated Testing", category: "Technical", description: "Test automation, E2E testing, and QA validation." },
  { id: "sk-8", name: "Communication & Leadership", category: "Soft Skill", description: "Client handling, team mentorship, and collaboration." },
];

export function useSkillMetricsData(options?: { userId?: string; projectId?: string }) {
  const { profile: myProfile } = useAuth();
  const queryClient = useQueryClient();
  const { userId, projectId } = options || {};

  const [filterCategory, setFilterCategory] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");

  // 1. All Skills Dictionary Query
  const { data: allSkills = [], isLoading: loadingSkills } = useQuery<Skill[]>({
    queryKey: ["skills-dictionary"],
    queryFn: async () => {
      try {
        const res = await analyticsApi.getSkillsDictionary();
        if (!res.skills || res.skills.length === 0) return SEED_SKILLS;
        return res.skills as Skill[];
      } catch {
        return SEED_SKILLS;
      }
    },
  });

  // 2 & 4. Employee Skills + Skill Evaluations Query (for a specific employee)
  const { data: employeeSkillBundle, isLoading: loadingEmployeeSkills } = useQuery({
    queryKey: ["employee-skills", userId],
    queryFn: async () => {
      if (!userId) return { employeeSkills: [] as EmployeeSkill[], skillEvaluations: [] as SkillEvaluation[] };
      const res = await analyticsApi.getEmployeeSkills(userId);
      return {
        employeeSkills: (res.employeeSkills || []) as EmployeeSkill[],
        skillEvaluations: (res.skillEvaluations || []) as SkillEvaluation[],
      };
    },
    enabled: !!userId,
  });

  const employeeSkills = employeeSkillBundle?.employeeSkills || [];
  const skillEvaluations = employeeSkillBundle?.skillEvaluations || [];

  // 3. Project Skill Requirements Query (for a specific project)
  const { data: projectRequirements = [], isLoading: loadingProjectRequirements } = useQuery<ProjectSkillRequirement[]>({
    queryKey: ["project-skill-requirements", projectId],
    queryFn: async () => {
      if (!projectId) return [];
      const res = await analyticsApi.getProjectSkillRequirements(projectId);
      return (res.projectRequirements || []) as ProjectSkillRequirement[];
    },
    enabled: !!projectId,
  });

  // 5. All Active Employees & Project Memberships (for Smart Recommendation Engine)
  const { data: recommendations = [], isLoading: loadingRecommendations } = useQuery<ResourceRecommendation[]>({
    queryKey: ["resource-recommendations", projectId, projectRequirements],
    queryFn: async () => {
      if (!projectId || projectRequirements.length === 0) return [];

      const { employees, allEmployeeSkills: allEmpSkills, activeMemberships } =
        await analyticsApi.getRecommendationsSource();

      if (!employees || employees.length === 0) return [];

      const empSkillsMap: Record<string, Record<string, { level: ProficiencyLevel; skill: Skill }>> = {};
      (allEmpSkills || []).forEach((es: any) => {
        empSkillsMap[es.user_id] = empSkillsMap[es.user_id] || {};
        empSkillsMap[es.user_id][es.skill_id] = {
          level: es.proficiency_level as ProficiencyLevel,
          skill: es.skills as Skill,
        };
      });

      const activeProjectsCountMap: Record<string, number> = {};
      (activeMemberships || []).forEach((m: any) => {
        activeProjectsCountMap[m.user_id] = (activeProjectsCountMap[m.user_id] || 0) + 1;
      });

      // Calculate candidate scores
      const totalReqWeight = projectRequirements.reduce((sum, req) => sum + (req.required_proficiency_level || 3), 0);

      const ranked: ResourceRecommendation[] = employees.map((emp) => {
        const empSkills = empSkillsMap[emp.id] || {};
        const matchedSkills: SkillMatchDetail[] = [];
        const missingSkills: SkillMatchDetail[] = [];
        let totalAchievedSkillLevel = 0;

        projectRequirements.forEach((req) => {
          const empSkillInfo = empSkills[req.skill_id];
          const actualLevel = empSkillInfo?.level || 0;
          const requiredLevel = req.required_proficiency_level;
          const skillName = req.skills?.name || "Required Skill";
          const category = (req.skills?.category || "Technical") as SkillCategory;
          const meets = actualLevel >= requiredLevel;

          const detail: SkillMatchDetail = {
            skillId: req.skill_id,
            skillName,
            category,
            requiredLevel,
            actualLevel: actualLevel as ProficiencyLevel,
            meetsRequirement: meets,
          };

          if (meets) {
            matchedSkills.push(detail);
          } else {
            missingSkills.push(detail);
          }

          totalAchievedSkillLevel += Math.min(actualLevel, requiredLevel);
        });

        // 1. Skill Match Score (0 - 100%)
        const skillMatchScore = totalReqWeight > 0
          ? Math.round((totalAchievedSkillLevel / totalReqWeight) * 100)
          : 100;

        // 2. Bandwidth Score (0 - 100%)
        const activeCount = activeProjectsCountMap[emp.id] || 0;
        const bandwidthScore = Math.max(0, 100 - activeCount * 25);

        // 3. Role Alignment Score (0 - 100%)
        const isEngOrDesign = ["Engineering", "Design", "SQA"].includes(emp.department || "");
        const roleAlignmentScore = isEngOrDesign ? 100 : 70;

        // Composite Match Score: 60% Skill + 30% Bandwidth + 10% Role Alignment
        const compositeMatchScore = Math.round(
          0.6 * skillMatchScore + 0.3 * bandwidthScore + 0.1 * roleAlignmentScore
        );

        return {
          userId: emp.id,
          fullName: emp.full_name,
          email: emp.email,
          role: emp.role,
          department: emp.department || "Other",
          avatarUrl: emp.avatar_url,
          compositeMatchScore,
          skillMatchScore,
          bandwidthScore,
          roleAlignmentScore,
          activeProjectsCount: activeCount,
          matchedSkills,
          missingSkills,
        };
      });

      return ranked.sort((a, b) => b.compositeMatchScore - a.compositeMatchScore);
    },
    enabled: !!projectId && projectRequirements.length > 0,
  });

  // --- Mutations ---

  const addSkillToDictionary = async (name: string, category: SkillCategory, description?: string) => {
    try {
      await analyticsApi.addSkillToDictionary({
        name: name.trim(),
        category,
        description: description?.trim() || null,
      });
      toast.success(`Skill "${name}" added to dictionary.`);
      queryClient.invalidateQueries({ queryKey: ["skills-dictionary"] });
    } catch (err: any) {
      toast.error(err.message || "Failed to add skill.");
    }
  };

  const updateEmployeeSkill = async (targetUserId: string, skillId: string, level: ProficiencyLevel) => {
    try {
      const seed = skillId.startsWith("sk-") ? SEED_SKILLS.find((s) => s.id === skillId) : null;
      const res = await analyticsApi.upsertEmployeeSkill(targetUserId, {
        skill_id: skillId,
        proficiency_level: level,
        seed: seed ? { name: seed.name, category: seed.category, description: seed.description } : null,
      });
      toast.success("Skill proficiency updated.");
      queryClient.invalidateQueries({ queryKey: ["employee-skills", targetUserId] });
      queryClient.invalidateQueries({ queryKey: ["skills-dictionary"] });
      queryClient.invalidateQueries({ queryKey: ["resource-recommendations"] });
      return res.skillId;
    } catch (err: any) {
      toast.error(err.message || "Failed to update skill.");
    }
  };

  const removeEmployeeSkill = async (targetUserId: string, skillId: string) => {
    try {
      await analyticsApi.removeEmployeeSkill(targetUserId, skillId);
      toast.success("Skill removed.");
      queryClient.invalidateQueries({ queryKey: ["employee-skills", targetUserId] });
      queryClient.invalidateQueries({ queryKey: ["resource-recommendations"] });
    } catch (err: any) {
      toast.error(err.message || "Failed to remove skill.");
    }
  };

  const addProjectRequirement = async (targetProjectId: string, skillId: string, requiredLevel: ProficiencyLevel) => {
    try {
      const seed = skillId.startsWith("sk-") ? SEED_SKILLS.find((s) => s.id === skillId) : null;
      await analyticsApi.upsertProjectSkillRequirement(targetProjectId, {
        skill_id: skillId,
        required_proficiency_level: requiredLevel,
        seed: seed ? { name: seed.name, category: seed.category, description: seed.description } : null,
      });
      toast.success("Project skill requirement added.");
      queryClient.invalidateQueries({ queryKey: ["project-skill-requirements", targetProjectId] });
      queryClient.invalidateQueries({ queryKey: ["skills-dictionary"] });
      queryClient.invalidateQueries({ queryKey: ["resource-recommendations"] });
    } catch (err: any) {
      toast.error(err.message || "Failed to add requirement.");
    }
  };

  const removeProjectRequirement = async (targetProjectId: string, skillId: string) => {
    try {
      await analyticsApi.removeProjectSkillRequirement(targetProjectId, skillId);
      toast.success("Skill requirement removed.");
      queryClient.invalidateQueries({ queryKey: ["project-skill-requirements", targetProjectId] });
      queryClient.invalidateQueries({ queryKey: ["resource-recommendations"] });
    } catch (err: any) {
      toast.error(err.message || "Failed to remove requirement.");
    }
  };

  const submitEvaluation = async (targetUserId: string, skillId: string, score: ProficiencyLevel, comments?: string) => {
    try {
      await analyticsApi.submitSkillEvaluation(targetUserId, {
        skill_id: skillId,
        score,
        comments: comments?.trim() || null,
      });
      toast.success("Skill evaluation submitted.");
      queryClient.invalidateQueries({ queryKey: ["employee-skills", targetUserId] });
      queryClient.invalidateQueries({ queryKey: ["skill-evaluations", targetUserId] });
    } catch (err: any) {
      toast.error(err.message || "Failed to submit evaluation.");
    }
  };

  const filteredSkills = useMemo(() => {
    return allSkills.filter((s) => {
      const matchCat = filterCategory === "all" || s.category === filterCategory;
      const matchSearch = !searchQuery || s.name.toLowerCase().includes(searchQuery.toLowerCase());
      return matchCat && matchSearch;
    });
  }, [allSkills, filterCategory, searchQuery]);

  return {
    allSkills,
    filteredSkills,
    loadingSkills,
    employeeSkills,
    loadingEmployeeSkills,
    projectRequirements,
    loadingProjectRequirements,
    skillEvaluations,
    recommendations,
    loadingRecommendations,
    filterCategory,
    setFilterCategory,
    searchQuery,
    setSearchQuery,
    addSkillToDictionary,
    updateEmployeeSkill,
    removeEmployeeSkill,
    addProjectRequirement,
    removeProjectRequirement,
    submitEvaluation,
  };
}
